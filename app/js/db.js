/* Heladería Tropical POS — capa de datos v2
 * IndexedDB (Dexie) con ventas atómicas, sesiones de caja,
 * movimientos de inventario y respaldos versionados.
 */
(function () {
  'use strict';

  const db = new Dexie('HeladeriaTropicalDB');

  /* ------------------------------------------------------------------ *
   * Esquema
   * ------------------------------------------------------------------ */
  db.version(1).stores({
    products: '++id, code, name, category, price, stock, description',
    invoices: '++id, date, total, subtotal, tax, paid, change',
    details: '++id, invoiceId, productId, code, name, price, quantity, total',
    categories: '++id, &name',
    settings: 'id, iva, stockMin, lastBackup',
    company: 'id, name, address, phone, email'
  });

  db.version(2).stores({
    products: '++id, code, name, category, active, stock',
    invoices: '++id, number, date, status, paymentMethod, sessionId',
    details: '++id, invoiceId, productId, code, category',
    categories: '++id, &name',
    settings: 'id',
    company: 'id',
    stockMovements: '++id, productId, date, type, invoiceId',
    cashSessions: '++id, status, openedAt, closedAt',
    cashMovements: '++id, sessionId, date, type'
  }).upgrade(async (tx) => {
    const now = new Date().toISOString();

    await tx.table('products').toCollection().modify((p) => {
      if (p.active === undefined) p.active = true;
      if (p.cost === undefined) p.cost = Math.round((Number(p.price) || 0) * 0.6);
      if (p.minStock === undefined) p.minStock = null;
      if (!p.createdAt) p.createdAt = now;
    });

    // Completar los detalles históricos con categoría y costo para que los
    // reportes de versiones anteriores no pierdan información.
    const productMap = new Map(
      (await tx.table('products').toArray()).map((product) => [Number(product.id), product])
    );
    const detailStats = new Map();
    const details = await tx.table('details').toArray();
    const upgradedDetails = details.map((detail) => {
      const product = productMap.get(Number(detail.productId));
      const quantity = Number(detail.quantity) || 0;
      const cost = product ? Number(product.cost) || 0 : 0;
      const invoiceId = Number(detail.invoiceId);
      const stats = detailStats.get(invoiceId) || { items: 0, cost: 0 };
      stats.items += quantity;
      stats.cost += cost * quantity;
      detailStats.set(invoiceId, stats);
      if (detail.category === undefined) {
        detail.category = product ? product.category || 'Sin categoría' : 'Sin categoría';
      }
      return detail;
    });
    if (upgradedDetails.length) {
      await tx.table('details').bulkPut(upgradedDetails);
    }

    await tx.table('invoices').toCollection().modify((inv) => {
      if (inv.number === undefined) inv.number = inv.id;
      if (!inv.status) inv.status = 'completed';
      if (!inv.paymentMethod) inv.paymentMethod = 'efectivo';
      if (inv.discount === undefined) inv.discount = 0;
      if (inv.sessionId === undefined) inv.sessionId = null;
      if (!inv.note) inv.note = '';
      const stats = detailStats.get(Number(inv.id));
      if (stats) {
        if (!inv.itemsCount) inv.itemsCount = stats.items;
        if (!inv.costTotal) inv.costTotal = Math.round(stats.cost);
        if (!inv.profit) {
          inv.profit = Math.round(
            (Number(inv.subtotal) || 0) - (Number(inv.discount) || 0) - stats.cost
          );
        }
      } else {
        if (inv.itemsCount === undefined) inv.itemsCount = 0;
        if (inv.costTotal === undefined) inv.costTotal = 0;
        if (inv.profit === undefined) inv.profit = 0;
      }
    });

    const settings = await tx.table('settings').get(1);
    if (settings && settings.sessionInitialized === undefined) {
      settings.sessionInitialized = true;
      await tx.table('settings').put(settings);
      await tx.table('cashSessions').add({
        openedAt: now,
        openingAmount: 0,
        status: 'open',
        note: 'Apertura al actualizar a la versión 2'
      });
    }
  });

  /* Comandas de cocina: se añaden sin tocar las tablas anteriores. */
  db.version(3).stores({
    orders: '++id, number, date, status, sessionId, invoiceId'
  }).upgrade(async (tx) => {
    // Los códigos se guardan en mayúsculas para que el lector de barras y la
    // búsqueda coincidan sin importar cómo se hayan escrito en la versión 1.
    await tx.table('products').toCollection().modify((product) => {
      if (product.code) product.code = String(product.code).trim().toUpperCase();
    });
    await tx.table('details').toCollection().modify((detail) => {
      if (detail.code) detail.code = String(detail.code).trim().toUpperCase();
    });
  });

  /* ------------------------------------------------------------------ *
   * Valores por defecto y estado en memoria
   * ------------------------------------------------------------------ */
  const DEFAULT_PRINTER = {
    name: 'system',
    type: 'both',
    paper: '80',
    copies: 1,
    autoTicket: false,
    autoCommand: false,
    header: 'Pedidos con amor',
    footer: '¡Gracias por su compra!'
  };

  const DEFAULT_SETTINGS = {
    id: 1,
    iva: 0,
    ivaIncluded: false,
    stockMin: 5,
    lastBackup: null,
    ticketFooter: '¡Gracias por su compra!',
    printer: { ...DEFAULT_PRINTER },
    seeded: false,
    sessionInitialized: false
  };

  const DEFAULT_COMPANY = {
    id: 1,
    name: 'Heladería Tropical',
    address: 'Av. Libertadores #123, Cúcuta',
    phone: '607-1234567',
    email: 'info@heladeria-tropical.com',
    taxId: ''
  };

  const state = {
    products: [],
    categories: [],
    settings: { ...DEFAULT_SETTINGS },
    company: { ...DEFAULT_COMPANY },
    session: null,
    ready: false
  };

  const PAYMENT_METHODS = ['efectivo', 'tarjeta', 'transferencia'];

  /* ------------------------------------------------------------------ *
   * Utilidades
   * ------------------------------------------------------------------ */
  const round = (n) => Math.round(Number(n) || 0);
  const nowISO = () => new Date().toISOString();

  function dayKey(value) {
    const d = value instanceof Date ? value : new Date(value);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function dayRange(date = new Date()) {
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { from: start.toISOString(), to: end.toISOString() };
  }

  function rangeFromDays(days) {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (Math.max(1, days) - 1));
    return { from: start.toISOString(), to: end.toISOString() };
  }

  function fail(code, message) {
    const error = new Error(message || code);
    error.code = code;
    return error;
  }

  function sortProducts(list) {
    return list.sort((a, b) => {
      const cat = String(a.category || '').localeCompare(String(b.category || ''), 'es');
      if (cat !== 0) return cat;
      return String(a.name || '').localeCompare(String(b.name || ''), 'es');
    });
  }

  function fillMissing(target, defaults) {
    const out = { ...target };
    Object.keys(defaults).forEach((key) => {
      if (out[key] === undefined) out[key] = defaults[key];
    });
    return out;
  }

  function normalizePrinter(value) {
    const printer = { ...DEFAULT_PRINTER, ...(value && typeof value === 'object' ? value : {}) };
    printer.name = String(printer.name || 'system');
    printer.type = ['both', 'ticket', 'command'].includes(printer.type) ? printer.type : 'both';
    printer.paper = String(printer.paper) === '58' ? '58' : '80';
    printer.copies = Math.min(3, Math.max(1, round(printer.copies) || 1));
    printer.autoTicket = Boolean(printer.autoTicket);
    printer.autoCommand = Boolean(printer.autoCommand);
    printer.header = String(printer.header || '');
    printer.footer = String(printer.footer || '');
    return printer;
  }

  /* ------------------------------------------------------------------ *
   * Datos de ejemplo
   * ------------------------------------------------------------------ */
  const SEED_PRODUCTS = [
    { code: 'PAL001', name: 'Paleta de Fresa', category: 'Paletas', price: 2500, cost: 1200, stock: 50, description: 'Paleta de agua sabor fresa natural' },
    { code: 'PAL002', name: 'Paleta de Limón', category: 'Paletas', price: 2500, cost: 1200, stock: 45, description: 'Paleta de agua sabor limón natural' },
    { code: 'PAL003', name: 'Paleta de Mango', category: 'Paletas', price: 2500, cost: 1200, stock: 40, description: 'Paleta de agua sabor mango natural' },
    { code: 'HEL001', name: 'Helado de Vainilla', category: 'Helados', price: 4000, cost: 1800, stock: 30, description: 'Helado cremoso sabor vainilla' },
    { code: 'HEL002', name: 'Helado de Chocolate', category: 'Helados', price: 4000, cost: 1800, stock: 35, description: 'Helado cremoso sabor chocolate' },
    { code: 'HEL003', name: 'Helado de Arequipe', category: 'Helados', price: 4500, cost: 2100, stock: 25, description: 'Helado cremoso sabor arequipe' },
    { code: 'HEL004', name: 'Helado de Fresa', category: 'Helados', price: 4000, cost: 1800, stock: 28, description: 'Helado cremoso sabor fresa' },
    { code: 'GRA001', name: 'Granizado de Mora', category: 'Granizados', price: 3500, cost: 1400, stock: 20, description: 'Granizado de mora natural' },
    { code: 'GRA002', name: 'Granizado de Lulo', category: 'Granizados', price: 3500, cost: 1400, stock: 18, description: 'Granizado de lulo natural' },
    { code: 'GRA003', name: 'Granizado de Maracuyá', category: 'Granizados', price: 3500, cost: 1400, stock: 22, description: 'Granizado de maracuyá natural' },
    { code: 'MAL001', name: 'Malteada de Chocolate', category: 'Malteadas', price: 5000, cost: 2300, stock: 15, description: 'Malteada cremosa de chocolate' },
    { code: 'MAL002', name: 'Malteada de Fresa', category: 'Malteadas', price: 5000, cost: 2300, stock: 12, description: 'Malteada cremosa de fresa' },
    { code: 'MAL003', name: 'Malteada de Vainilla', category: 'Malteadas', price: 5000, cost: 2300, stock: 10, description: 'Malteada cremosa de vainilla' },
    { code: 'SUN001', name: 'Sundae de Brownie', category: 'Sundaes', price: 6500, cost: 3000, stock: 8, description: 'Sundae con brownie y helado' },
    { code: 'SUN002', name: 'Sundae Tres Leches', category: 'Sundaes', price: 6500, cost: 3100, stock: 6, description: 'Sundae con torta tres leches' },
    { code: 'SUN003', name: 'Sundae de Frutas', category: 'Sundaes', price: 6000, cost: 2700, stock: 10, description: 'Sundae con frutas frescas' },
    { code: 'ESP001', name: 'Banana Split', category: 'Especiales', price: 8500, cost: 3900, stock: 12, description: 'Banano, tres bolas de helado y toppings' },
    { code: 'ESP002', name: 'Copa Tropical', category: 'Especiales', price: 7500, cost: 3300, stock: 14, description: 'Helado, frutas de la región y crema' },
    { code: 'ESP003', name: 'Brownie con Helado', category: 'Especiales', price: 7000, cost: 3200, stock: 10, description: 'Brownie tibio con bola de vainilla' }
  ];

  const SEED_CATEGORIES = ['Paletas', 'Helados', 'Granizados', 'Malteadas', 'Sundaes', 'Especiales'];

  /* ------------------------------------------------------------------ *
   * Inicialización
   * ------------------------------------------------------------------ */
  async function seed() {
    const now = nowISO();
    await db.transaction('rw', db.products, db.categories, db.settings, db.company, db.cashSessions, async () => {
      if ((await db.categories.count()) === 0) {
        await db.categories.bulkAdd(SEED_CATEGORIES.map((name) => ({ name })));
      }
      if ((await db.products.count()) === 0) {
        await db.products.bulkAdd(SEED_PRODUCTS.map((p) => ({
          ...p,
          active: true,
          minStock: null,
          createdAt: now
        })));
      }
      const currentSettings = await db.settings.get(1);
      if (!currentSettings) {
        await db.settings.add({ ...DEFAULT_SETTINGS, seeded: true, sessionInitialized: true });
      }
      const company = await db.company.get(1);
      if (!company) {
        await db.company.add({ ...DEFAULT_COMPANY });
      }
    });
  }

  async function ensureDefaults() {
    let settings = await db.settings.get(1);
    if (!settings) {
      await db.settings.add({ ...DEFAULT_SETTINGS });
      settings = await db.settings.get(1);
    } else {
      const merged = fillMissing(settings, DEFAULT_SETTINGS);
      merged.printer = normalizePrinter(merged.printer);
      if (JSON.stringify(merged) !== JSON.stringify(settings)) {
        await db.settings.put(merged);
        settings = merged;
      }
    }

    let company = await db.company.get(1);
    if (!company) {
      await db.company.add({ ...DEFAULT_COMPANY });
    } else {
      const merged = fillMissing(company, DEFAULT_COMPANY);
      if (JSON.stringify(merged) !== JSON.stringify(company)) {
        await db.company.put(merged);
      }
    }

    if (!settings.sessionInitialized) {
      const openSession = await db.cashSessions.where('status').equals('open').first();
      if (!openSession) {
        await db.cashSessions.add({
          openedAt: nowISO(),
          openingAmount: 0,
          status: 'open',
          note: 'Apertura inicial'
        });
      }
      await db.settings.update(1, { sessionInitialized: true });
    }
  }

  async function refresh() {
    const [products, categories, settings, company, session] = await Promise.all([
      db.products.toArray(),
      db.categories.toArray(),
      db.settings.get(1),
      db.company.get(1),
      db.cashSessions.where('status').equals('open').first()
    ]);
    state.products = sortProducts(products);
    state.categories = categories.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    state.settings = settings ? fillMissing(settings, DEFAULT_SETTINGS) : { ...DEFAULT_SETTINGS, printer: { ...DEFAULT_PRINTER } };
    state.settings.printer = normalizePrinter(state.settings.printer);
    state.company = company ? fillMissing(company, DEFAULT_COMPANY) : { ...DEFAULT_COMPANY };
    state.session = session || null;
    return state;
  }

  async function init() {
    await db.open();
    const settings = await db.settings.get(1);
    if (!settings) {
      await seed();
    }
    await ensureDefaults();
    await refresh();
    state.ready = true;
    return state;
  }

  /* ------------------------------------------------------------------ *
   * Productos
   * ------------------------------------------------------------------ */
  function minStockOf(product) {
    if (product && product.minStock !== null && product.minStock !== undefined) {
      return Number(product.minStock);
    }
    return Number(state.settings.stockMin) || 0;
  }

  function stockStatus(product) {
    if (!product) return 'out';
    if (Number(product.stock) <= 0) return 'out';
    if (Number(product.stock) <= minStockOf(product)) return 'low';
    return 'ok';
  }

  function filterProducts({ search = '', category = '', status = 'all' } = {}) {
    const term = String(search || '').trim().toLowerCase();
    return state.products.filter((p) => {
      if (category && p.category !== category) return false;
      const st = stockStatus(p);
      if (status === 'low' && st !== 'low') return false;
      if (status === 'out' && st !== 'out') return false;
      if (status === 'active' && p.active === false) return false;
      if (status === 'inactive' && p.active !== false) return false;
      if (term) {
        const haystack = `${p.code || ''} ${p.name || ''} ${p.category || ''}`.toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      return true;
    });
  }

  function sellableProducts(search = '') {
    const term = String(search || '').trim().toLowerCase();
    return state.products.filter((p) => {
      if (p.active === false) return false;
      if (Number(p.stock) <= 0) return false;
      if (!term) return true;
      const haystack = `${p.code || ''} ${p.name || ''} ${p.category || ''}`.toLowerCase();
      return haystack.includes(term);
    });
  }

  function getProduct(id) {
    return state.products.find((p) => Number(p.id) === Number(id)) || null;
  }

  async function saveProduct(data, id = null) {
    const code = String(data.code || '').trim().toUpperCase();
    const name = String(data.name || '').trim();
    const category = String(data.category || '').trim();
    const price = round(data.price);
    const cost = round(data.cost);
    const stock = round(data.stock);

    if (!code) throw fail('CODE', 'El código es obligatorio.');
    if (!name) throw fail('NAME', 'El nombre es obligatorio.');
    if (!category) throw fail('CATEGORY', 'Selecciona una categoría.');
    if (price < 0) throw fail('PRICE', 'El precio no puede ser negativo.');
    if (cost < 0) throw fail('COST', 'El costo no puede ser negativo.');
    if (stock < 0) throw fail('STOCK', 'El stock no puede ser negativo.');

    const duplicate = await db.products.where('code').equals(code).first();
    if (duplicate && Number(duplicate.id) !== Number(id)) {
      throw fail('DUP_CODE', `El código ${code} ya está en uso por "${duplicate.name}".`);
    }

    if (id) {
      const existing = await db.products.get(Number(id));
      if (!existing) throw fail('NOT_FOUND', 'El producto ya no existe.');
      await db.products.update(Number(id), {
        code,
        name,
        category,
        price,
        cost,
        description: String(data.description || '').trim(),
        active: data.active !== false,
        minStock: data.minStock === '' || data.minStock === null || data.minStock === undefined
          ? null
          : Math.max(0, round(data.minStock)),
        updatedAt: nowISO()
      });
      return Number(id);
    }

    let newId = null;
    await db.transaction('rw', db.products, db.stockMovements, async () => {
      newId = await db.products.add({
        code,
        name,
        category,
        price,
        cost,
        stock,
        description: String(data.description || '').trim(),
        active: data.active !== false,
        minStock: data.minStock === '' || data.minStock === null || data.minStock === undefined
          ? null
          : Math.max(0, round(data.minStock)),
        createdAt: nowISO(),
        updatedAt: nowISO()
      });
      if (stock > 0) {
        await db.stockMovements.add({
          productId: newId,
          date: nowISO(),
          type: 'initial',
          qty: stock,
          before: 0,
          after: stock,
          reason: 'Stock inicial'
        });
      }
    });
    return newId;
  }

  async function adjustStock(productId, { mode = 'in', quantity = 0, reason = '' } = {}) {
    const id = Number(productId);
    const qty = round(quantity);
    if (qty < 0) throw fail('QTY', 'La cantidad no puede ser negativa.');
    if (mode !== 'set' && qty === 0) throw fail('QTY', 'Ingresa una cantidad mayor a cero.');

    await db.transaction('rw', db.products, db.stockMovements, async () => {
      const product = await db.products.get(id);
      if (!product) throw fail('NOT_FOUND', 'El producto ya no existe.');
      const before = Number(product.stock) || 0;
      let after = before;
      if (mode === 'in') after = before + qty;
      if (mode === 'out') after = before - qty;
      if (mode === 'set') after = qty;
      if (after < 0) throw fail('NEGATIVE', 'El stock no puede quedar negativo.');
      if (after === before && mode !== 'set') return;

      await db.products.update(id, { stock: after, updatedAt: nowISO() });
      await db.stockMovements.add({
        productId: id,
        date: nowISO(),
        type: mode === 'out' ? 'out' : 'adjust',
        qty: after - before,
        before,
        after,
        reason: String(reason || '').trim() || 'Ajuste manual'
      });
    });
  }

  async function toggleProductActive(productId) {
    const product = await db.products.get(Number(productId));
    if (!product) throw fail('NOT_FOUND', 'El producto ya no existe.');
    await db.products.update(Number(productId), {
      active: product.active === false,
      updatedAt: nowISO()
    });
  }

  async function deleteProduct(productId) {
    const id = Number(productId);
    const used = await db.details.where('productId').equals(id).count();
    if (used > 0) {
      throw fail('HAS_SALES', 'Este producto tiene ventas registradas. Desactívalo en lugar de eliminarlo.');
    }
    await db.transaction('rw', db.products, db.stockMovements, async () => {
      await db.stockMovements.where('productId').equals(id).delete();
      await db.products.delete(id);
    });
  }

  async function addCategory(name) {
    const clean = String(name || '').trim();
    if (!clean) throw fail('NAME', 'Escribe el nombre de la categoría.');
    const key = clean.toLocaleLowerCase('es');
    const existing = await db.categories.toArray();
    const clash = existing.find(
      (category) => String(category.name || '').trim().toLocaleLowerCase('es') === key
    );
    if (clash) throw fail('DUP', `La categoría "${clash.name}" ya existe.`);
    await db.categories.add({ name: clean });
    return clean;
  }

  /* ------------------------------------------------------------------ *
   * Ventas
   * ------------------------------------------------------------------ */
  function computeTotals(subtotal, discount, settings) {
    const rate = (Number(settings.iva) || 0) / 100;
    const disc = Math.max(0, Math.min(round(discount), round(subtotal)));
    const base = subtotal - disc;
    let tax;
    let total;
    if (settings.ivaIncluded) {
      tax = rate > 0 ? Math.round(base - base / (1 + rate)) : 0;
      total = base;
    } else {
      tax = Math.round(base * rate);
      total = base + tax;
    }
    return { subtotal: round(subtotal), discount: disc, tax, total: round(total), rate };
  }

  async function createSale({ items = [], discount = 0, paymentMethod = 'efectivo', paid = 0, note = '' } = {}) {
    if (!Array.isArray(items) || items.length === 0) {
      throw fail('EMPTY', 'Agrega al menos un producto al ticket.');
    }
    if (!state.session) {
      throw fail('NO_SESSION', 'Abre la caja antes de cobrar.');
    }

    return db.transaction('rw', db.invoices, db.details, db.products, db.stockMovements, db.settings, async () => {
      const settings = (await db.settings.get(1)) || { ...DEFAULT_SETTINGS };
      const lines = [];
      let subtotal = 0;
      let costTotal = 0;

      for (const item of items) {
        const product = await db.products.get(Number(item.productId));
        if (!product) {
          throw fail('PRODUCT', `"${item.name}" ya no existe en el inventario.`);
        }
        if (product.active === false) {
          throw fail('INACTIVE', `"${product.name}" está desactivado.`);
        }
        const qty = round(item.quantity);
        if (qty <= 0) {
          throw fail('QTY', `Cantidad inválida para "${product.name}".`);
        }
        if (Number(product.stock) < qty) {
          throw fail('STOCK', `Stock insuficiente de "${product.name}". Disponible: ${product.stock}.`);
        }
        const price = round(item.price !== undefined ? item.price : product.price);
        const lineTotal = price * qty;
        subtotal += lineTotal;
        costTotal += (Number(product.cost) || 0) * qty;
        lines.push({
          productId: product.id,
          code: product.code,
          name: product.name,
          category: product.category,
          price,
          quantity: qty,
          total: lineTotal
        });
      }

      const totals = computeTotals(subtotal, discount, settings);
      const method = PAYMENT_METHODS.includes(paymentMethod) ? paymentMethod : 'efectivo';
      const paidAmount = method === 'efectivo' ? round(paid) : totals.total;
      if (method === 'efectivo' && paidAmount < totals.total) {
        throw fail('PAYMENT', 'El pago recibido es menor que el total.');
      }
      const change = method === 'efectivo' ? paidAmount - totals.total : 0;
      const rate = (Number(settings.iva) || 0) / 100;
      const netRevenue = settings.ivaIncluded && rate > 0
        ? Math.round((totals.subtotal - totals.discount) / (1 + rate))
        : (totals.subtotal - totals.discount);
      const profit = Math.round(netRevenue - costTotal);

      const last = await db.invoices.orderBy('number').last();
      const number = last && Number.isFinite(Number(last.number)) ? Number(last.number) + 1 : 1;
      const date = nowISO();

      const invoice = {
        number,
        date,
        subtotal: totals.subtotal,
        discount: totals.discount,
        tax: totals.tax,
        total: totals.total,
        paid: paidAmount,
        change,
        paymentMethod: method,
        status: 'completed',
        sessionId: state.session.id,
        itemsCount: lines.reduce((sum, line) => sum + line.quantity, 0),
        costTotal,
        profit,
        note: String(note || '').trim()
      };

      const invoiceId = await db.invoices.add(invoice);

      for (const line of lines) {
        await db.details.add({ invoiceId, ...line });
        const product = await db.products.get(line.productId);
        const before = Number(product.stock) || 0;
        const after = before - line.quantity;
        await db.products.update(line.productId, { stock: after, updatedAt: date });
        await db.stockMovements.add({
          productId: line.productId,
          date,
          type: 'sale',
          qty: -line.quantity,
          before,
          after,
          invoiceId,
          reason: `Venta #${number}`
        });
      }

      return { id: invoiceId, ...invoice };
    });
  }

  async function voidInvoice(invoiceId, reason = '') {
    const id = Number(invoiceId);
    return db.transaction('rw', db.invoices, db.details, db.products, db.stockMovements, async () => {
      const invoice = await db.invoices.get(id);
      if (!invoice) throw fail('NOT_FOUND', 'La venta no existe.');
      if (invoice.status === 'voided') throw fail('ALREADY_VOID', 'Esta venta ya fue anulada.');
      const details = await db.details.where('invoiceId').equals(id).toArray();
      const date = nowISO();

      for (const detail of details) {
        const product = await db.products.get(detail.productId);
        if (!product) continue;
        const before = Number(product.stock) || 0;
        const after = before + detail.quantity;
        await db.products.update(detail.productId, { stock: after, updatedAt: date });
        await db.stockMovements.add({
          productId: detail.productId,
          date,
          type: 'void',
          qty: detail.quantity,
          before,
          after,
          invoiceId: id,
          reason: `Anulación venta #${invoice.number}`
        });
      }

      await db.invoices.update(id, {
        status: 'voided',
        voidedAt: date,
        voidReason: String(reason || '').trim() || 'Sin motivo registrado'
      });
      return true;
    });
  }

  async function getInvoice(invoiceId) {
    const invoice = await db.invoices.get(Number(invoiceId));
    if (!invoice) return null;
    const details = await db.details.where('invoiceId').equals(Number(invoiceId)).toArray();
    return { invoice, details };
  }

  async function listInvoices({
    from = null,
    to = null,
    search = '',
    payment = '',
    status = '',
    page = 1,
    pageSize = 15
  } = {}) {
    let collection;
    if (from && to) {
      collection = db.invoices.where('date').between(from, to, true, true);
    } else if (from) {
      collection = db.invoices.where('date').aboveOrEqual(from);
    } else if (to) {
      collection = db.invoices.where('date').belowOrEqual(to);
    } else {
      collection = db.invoices.toCollection();
    }

    let rows = await collection.reverse().toArray();
    const term = String(search || '').trim().toLowerCase();

    rows = rows.filter((invoice) => {
      if (payment && invoice.paymentMethod !== payment) return false;
      if (status && invoice.status !== status) return false;
      if (term) {
        const haystack = `${invoice.number} ${invoice.id} ${invoice.note || ''}`.toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      return true;
    });

    const total = rows.length;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const currentPage = Math.min(Math.max(1, Number(page) || 1), pages);
    const start = (currentPage - 1) * pageSize;
    return {
      rows: rows.slice(start, start + pageSize),
      total,
      page: currentPage,
      pages,
      pageSize
    };
  }

  async function getRecentInvoices(limit = 8) {
    return db.invoices.orderBy('date').reverse().limit(limit).toArray();
  }

  /* ------------------------------------------------------------------ *
   * Comandas de cocina
   * ------------------------------------------------------------------ */
  async function createOrder({ items = [], invoiceId = null, note = '' } = {}) {
    const clean = (Array.isArray(items) ? items : [])
      .map((item) => ({
        productId: item.productId === undefined ? null : Number(item.productId),
        name: String(item.name || '').trim(),
        category: String(item.category || '').trim(),
        quantity: round(item.quantity)
      }))
      .filter((item) => item.name && item.quantity > 0);

    if (!clean.length) {
      throw fail('EMPTY_ORDER', 'No hay ítems nuevos para enviar a cocina.');
    }

    return db.transaction('rw', db.orders, async () => {
      const last = await db.orders.orderBy('number').last();
      const number = last && Number.isFinite(Number(last.number)) ? Number(last.number) + 1 : 1;
      const date = nowISO();
      const order = {
        number,
        date,
        status: 'pending',
        items: clean,
        sessionId: state.session ? state.session.id : null,
        invoiceId: invoiceId === null || invoiceId === undefined ? null : Number(invoiceId),
        note: String(note || '').trim()
      };
      const id = await db.orders.add(order);
      return { id, ...order };
    });
  }

  async function getOrder(orderId) {
    return (await db.orders.get(Number(orderId))) || null;
  }

  async function listOrders({ status = '', limit = 100 } = {}) {
    let rows = await db.orders.orderBy('date').reverse().toArray();
    if (status) rows = rows.filter((order) => order.status === status);
    if (limit) rows = rows.slice(0, Math.max(1, Number(limit) || 100));
    return rows;
  }

  async function updateOrderStatus(orderId, status) {
    if (!['pending', 'ready', 'delivered'].includes(status)) {
      throw fail('ORDER_STATUS', 'Estado de comanda inválido.');
    }
    const id = Number(orderId);
    const order = await db.orders.get(id);
    if (!order) throw fail('NOT_FOUND', 'La comanda ya no existe.');
    await db.orders.update(id, { status, updatedAt: nowISO() });
    return { ...order, status };
  }

  async function getDashboard() {
    const { from, to } = dayRange();
    const invoices = await db.invoices.where('date').between(from, to, true, true).toArray();
    const completed = invoices.filter((inv) => inv.status === 'completed');
    const sales = completed.reduce((sum, inv) => sum + (Number(inv.total) || 0), 0);
    const tickets = completed.length;
    const average = tickets > 0 ? Math.round(sales / tickets) : 0;
    const summary = await getSessionSummary();
    return {
      sales,
      tickets,
      average,
      cashExpected: summary ? summary.expected : 0,
      completed,
      voided: invoices.length - completed.length,
      recent: await getRecentInvoices(8)
    };
  }

  /* ------------------------------------------------------------------ *
   * Caja
   * ------------------------------------------------------------------ */
  async function getSessionSummary() {
    const session = state.session;
    if (!session) return null;

    const invoices = await db.invoices.where('sessionId').equals(session.id).toArray();
    const completed = invoices.filter((inv) => inv.status === 'completed');
    const byMethod = { efectivo: 0, tarjeta: 0, transferencia: 0 };
    completed.forEach((inv) => {
      const method = byMethod[inv.paymentMethod] === undefined ? 'efectivo' : inv.paymentMethod;
      byMethod[method] += Number(inv.total) || 0;
    });

    const movements = await db.cashMovements.where('sessionId').equals(session.id).toArray();
    movements.sort((a, b) => new Date(b.date) - new Date(a.date));
    const cashIn = movements.filter((m) => m.type === 'in').reduce((sum, m) => sum + Number(m.amount || 0), 0);
    const cashOut = movements.filter((m) => m.type === 'out').reduce((sum, m) => sum + Number(m.amount || 0), 0);
    const expected = Number(session.openingAmount || 0) + byMethod.efectivo + cashIn - cashOut;

    return {
      session,
      invoices: completed,
      totalSales: completed.reduce((sum, inv) => sum + (Number(inv.total) || 0), 0),
      byMethod,
      movements,
      cashIn,
      cashOut,
      expected,
      tickets: completed.length
    };
  }

  async function openSession(openingAmount = 0, note = '') {
    if (state.session) throw fail('ALREADY_OPEN', 'Ya hay una caja abierta.');
    const id = await db.cashSessions.add({
      openedAt: nowISO(),
      openingAmount: Math.max(0, round(openingAmount)),
      status: 'open',
      note: String(note || '').trim()
    });
    await db.settings.update(1, { sessionInitialized: true });
    await refresh();
    return id;
  }

  async function closeSession(countedAmount = 0, note = '') {
    if (!state.session) throw fail('NO_SESSION', 'No hay una caja abierta.');
    const summary = await getSessionSummary();
    const counted = Math.max(0, round(countedAmount));
    const difference = counted - summary.expected;
    await db.cashSessions.update(state.session.id, {
      status: 'closed',
      closedAt: nowISO(),
      countedAmount: counted,
      expectedAmount: summary.expected,
      difference,
      closingNote: String(note || '').trim()
    });
    await refresh();
    return { ...summary, countedAmount: counted, difference };
  }

  async function addCashMovement(type, amount, note = '') {
    if (!state.session) throw fail('NO_SESSION', 'Abre la caja primero.');
    const value = round(amount);
    if (value <= 0) throw fail('AMOUNT', 'El monto debe ser mayor a cero.');
    if (!['in', 'out'].includes(type)) throw fail('TYPE', 'Tipo de movimiento inválido.');
    await db.cashMovements.add({
      sessionId: state.session.id,
      date: nowISO(),
      type,
      amount: value,
      note: String(note || '').trim()
    });
  }

  async function listSessions(limit = 12) {
    const sessions = await db.cashSessions.orderBy('openedAt').reverse().limit(limit).toArray();
    return sessions;
  }

  async function getSessionMovements(sessionId) {
    const movements = await db.cashMovements.where('sessionId').equals(Number(sessionId)).toArray();
    return movements.sort((a, b) => new Date(a.date) - new Date(b.date));
  }

  /* ------------------------------------------------------------------ *
   * Reportes
   * ------------------------------------------------------------------ */
  async function getReports(days = 7) {
    const { from, to } = rangeFromDays(days);
    const invoices = await db.invoices.where('date').between(from, to, true, true).toArray();
    const completed = invoices.filter((inv) => inv.status === 'completed');
    const ids = completed.map((inv) => inv.id);
    const details = ids.length ? await db.details.where('invoiceId').anyOf(ids).toArray() : [];

    const sales = completed.reduce((sum, inv) => sum + (Number(inv.total) || 0), 0);
    const profit = completed.reduce((sum, inv) => sum + (Number(inv.profit) || 0), 0);
    const tax = completed.reduce((sum, inv) => sum + (Number(inv.tax) || 0), 0);
    const discount = completed.reduce((sum, inv) => sum + (Number(inv.discount) || 0), 0);

    const dayMap = new Map();
    for (let i = days - 1; i >= 0; i -= 1) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      dayMap.set(dayKey(d), { label: d, total: 0, tickets: 0 });
    }
    completed.forEach((inv) => {
      const key = dayKey(inv.date);
      const entry = dayMap.get(key);
      if (entry) {
        entry.total += Number(inv.total) || 0;
        entry.tickets += 1;
      }
    });

    const productMap = new Map();
    const categoryMap = new Map();
    details.forEach((detail) => {
      const key = detail.productId || detail.code;
      if (!productMap.has(key)) {
        productMap.set(key, {
          name: detail.name,
          code: detail.code,
          quantity: 0,
          revenue: 0
        });
      }
      const entry = productMap.get(key);
      entry.quantity += Number(detail.quantity) || 0;
      entry.revenue += Number(detail.total) || 0;

      const category = detail.category || 'Sin categoría';
      categoryMap.set(category, (categoryMap.get(category) || 0) + (Number(detail.total) || 0));
    });

    const paymentMap = { efectivo: 0, tarjeta: 0, transferencia: 0 };
    completed.forEach((inv) => {
      const method = paymentMap[inv.paymentMethod] === undefined ? 'efectivo' : inv.paymentMethod;
      paymentMap[method] += Number(inv.total) || 0;
    });

    return {
      from,
      to,
      completed,
      sales,
      profit,
      tax,
      discount,
      tickets: completed.length,
      average: completed.length ? Math.round(sales / completed.length) : 0,
      days: Array.from(dayMap.values()),
      topProducts: Array.from(productMap.values())
        .sort((a, b) => b.quantity - a.quantity)
        .slice(0, 8),
      categories: Array.from(categoryMap.entries())
        .map(([name, total]) => ({ name, total }))
        .sort((a, b) => b.total - a.total),
      payments: paymentMap
    };
  }

  /* ------------------------------------------------------------------ *
   * Configuración y respaldos
   * ------------------------------------------------------------------ */
  async function saveCompany(data) {
    const company = {
      id: 1,
      name: String(data.name || '').trim() || DEFAULT_COMPANY.name,
      address: String(data.address || '').trim(),
      phone: String(data.phone || '').trim(),
      email: String(data.email || '').trim(),
      taxId: String(data.taxId || '').trim()
    };
    await db.company.put(company);
    await refresh();
    return company;
  }

  async function saveSettings(data) {
    const iva = Number(data.iva);
    const stockMin = round(data.stockMin);
    if (!Number.isFinite(iva) || iva < 0 || iva > 100) {
      throw fail('IVA', 'El IVA debe estar entre 0 y 100.');
    }
    if (stockMin < 0) throw fail('STOCK', 'El stock mínimo no puede ser negativo.');
    const current = (await db.settings.get(1)) || { ...DEFAULT_SETTINGS };
    await db.settings.put({
      ...current,
      iva,
      ivaIncluded: Boolean(data.ivaIncluded),
      stockMin,
      ticketFooter: String(data.ticketFooter || '').trim()
    });
    await refresh();
  }

  async function savePrintSettings(data = {}) {
    const current = (await db.settings.get(1)) || { ...DEFAULT_SETTINGS, printer: { ...DEFAULT_PRINTER } };
    const printer = normalizePrinter({ ...(current.printer || {}), ...data });
    await db.settings.put({ ...current, printer });
    await refresh();
    return printer;
  }

  async function exportBackup() {
    const data = {
      app: 'HeladeriaTropicalPOS',
      version: 3,
      exportedAt: nowISO(),
      products: await db.products.toArray(),
      invoices: await db.invoices.toArray(),
      details: await db.details.toArray(),
      categories: await db.categories.toArray(),
      settings: await db.settings.toArray(),
      company: await db.company.toArray(),
      stockMovements: await db.stockMovements.toArray(),
      cashSessions: await db.cashSessions.toArray(),
      cashMovements: await db.cashMovements.toArray(),
      orders: await db.orders.toArray()
    };
    return data;
  }

  async function markBackup() {
    await db.settings.update(1, { lastBackup: Date.now() });
    await refresh();
  }

  async function importBackup(data) {
    if (!data || typeof data !== 'object') {
      throw fail('FORMAT', 'El archivo no es un respaldo válido.');
    }
    if (!Array.isArray(data.products) || !Array.isArray(data.invoices)) {
      throw fail('FORMAT', 'El respaldo no contiene productos y ventas.');
    }

    const products = data.products.map((p, index) => ({
      ...p,
      id: p.id !== undefined ? p.id : index + 1,
      active: p.active !== false,
      cost: Number(p.cost) || Math.round((Number(p.price) || 0) * 0.6),
      minStock: p.minStock === undefined ? null : p.minStock,
      createdAt: p.createdAt || nowISO()
    }));

    const productById = new Map(products.map((p) => [Number(p.id), p]));
    const invoices = data.invoices.map((inv, index) => ({
      ...inv,
      number: inv.number !== undefined ? inv.number : (inv.id !== undefined ? inv.id : index + 1),
      status: inv.status || 'completed',
      paymentMethod: inv.paymentMethod || 'efectivo',
      discount: Number(inv.discount) || 0,
      itemsCount: Number(inv.itemsCount) || 0,
      costTotal: Number(inv.costTotal) || 0,
      profit: Number(inv.profit) || 0,
      sessionId: inv.sessionId === undefined ? null : inv.sessionId,
      note: inv.note || ''
    }));

    const details = (Array.isArray(data.details) ? data.details : []).map((detail) => {
      const product = productById.get(Number(detail.productId));
      return {
        ...detail,
        category: detail.category || (product ? product.category : 'Sin categoría')
      };
    });

    const invoiceIds = new Set(invoices.map((inv) => Number(inv.id)));
    const cleanDetails = details.filter((d) => invoiceIds.has(Number(d.invoiceId)));
    const settings = fillMissing(
      Array.isArray(data.settings) ? (data.settings[0] || {}) : (data.settings || {}),
      { ...DEFAULT_SETTINGS, seeded: true, sessionInitialized: true }
    );
    settings.id = 1;
    settings.sessionInitialized = true;
    const company = fillMissing(
      Array.isArray(data.company) ? (data.company[0] || {}) : (data.company || {}),
      DEFAULT_COMPANY
    );
    company.id = 1;

    const categoryNames = new Map();
    if (Array.isArray(data.categories)) {
      data.categories.forEach((c) => {
        if (c && c.name) {
          const name = String(c.name).trim();
          if (name) categoryNames.set(name.toLocaleLowerCase('es'), name);
        }
      });
    }
    products.forEach((p) => {
      if (p.category) {
        const name = String(p.category).trim();
        if (name) categoryNames.set(name.toLocaleLowerCase('es'), name);
      }
    });
    const categories = Array.from(categoryNames.values())
      .filter(Boolean)
      .map((name, index) => ({ id: index + 1, name }));

    const cashSessions = Array.isArray(data.cashSessions) ? data.cashSessions : [];
    const cashMovements = Array.isArray(data.cashMovements) ? data.cashMovements : [];
    const stockMovements = Array.isArray(data.stockMovements) ? data.stockMovements : [];
    const orders = (Array.isArray(data.orders) ? data.orders : []).map((order, index) => ({
      ...order,
      number: Number(order.number) || index + 1,
      status: ['pending', 'ready', 'delivered'].includes(order.status) ? order.status : 'pending',
      items: Array.isArray(order.items) ? order.items : [],
      sessionId: order.sessionId === undefined ? null : order.sessionId,
      invoiceId: order.invoiceId === undefined ? null : order.invoiceId,
      note: order.note || ''
    }));

    await db.transaction(
      'rw',
      db.products,
      db.invoices,
      db.details,
      db.categories,
      db.settings,
      db.company,
      db.stockMovements,
      db.cashSessions,
      db.cashMovements,
      db.orders,
      async () => {
        await Promise.all([
          db.products.clear(),
          db.invoices.clear(),
          db.details.clear(),
          db.categories.clear(),
          db.settings.clear(),
          db.company.clear(),
          db.stockMovements.clear(),
          db.cashSessions.clear(),
          db.cashMovements.clear(),
          db.orders.clear()
        ]);

        if (products.length) await db.products.bulkAdd(products);
        if (invoices.length) await db.invoices.bulkAdd(invoices);
        if (cleanDetails.length) await db.details.bulkAdd(cleanDetails);
        if (categories.length) await db.categories.bulkAdd(categories);
        await db.settings.add(settings);
        await db.company.add(company);
        if (stockMovements.length) await db.stockMovements.bulkAdd(stockMovements);
        if (cashSessions.length) await db.cashSessions.bulkAdd(cashSessions);
        if (cashMovements.length) await db.cashMovements.bulkAdd(cashMovements);
        if (orders.length) await db.orders.bulkAdd(orders);
      }
    );

    await refresh();
  }

  async function resetAll() {
    await db.transaction(
      'rw',
      db.products,
      db.invoices,
      db.details,
      db.categories,
      db.settings,
      db.company,
      db.stockMovements,
      db.cashSessions,
      db.cashMovements,
      db.orders,
      async () => {
        await Promise.all([
          db.products.clear(),
          db.invoices.clear(),
          db.details.clear(),
          db.categories.clear(),
          db.settings.clear(),
          db.company.clear(),
          db.stockMovements.clear(),
          db.cashSessions.clear(),
          db.cashMovements.clear(),
          db.orders.clear()
        ]);
      }
    );
    await seed();
    await refresh();
  }

  /* ------------------------------------------------------------------ *
   * API pública
   * ------------------------------------------------------------------ */
  window.POSDB = {
    db,
    state,
    init,
    refresh,
    dayRange,
    rangeFromDays,
    minStockOf,
    stockStatus,
    filterProducts,
    sellableProducts,
    getProduct,
    saveProduct,
    adjustStock,
    toggleProductActive,
    deleteProduct,
    addCategory,
    computeTotals,
    createSale,
    voidInvoice,
    getInvoice,
    listInvoices,
    getRecentInvoices,
    createOrder,
    getOrder,
    listOrders,
    updateOrderStatus,
    getDashboard,
    getSessionSummary,
    openSession,
    closeSession,
    addCashMovement,
    listSessions,
    getSessionMovements,
    getReports,
    saveCompany,
    saveSettings,
    savePrintSettings,
    exportBackup,
    markBackup,
    importBackup,
    resetAll
  };
})();
