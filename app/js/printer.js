/* Heladería Tropical POS — capa de impresión
 * ------------------------------------------------------------------
 * Esta capa NO abre puertos, no usa librerías nativas y no inventa IPC.
 * Hoy imprime con la hoja dedicada #print-area y window.print(); el
 * diálogo del sistema permite elegir la impresora térmica.
 *
 * Punto de extensión documentado:
 *   Si en el futuro preload.js expone:
 *     window.desktop.print = {
 *       listPrinters(),
 *       ticket({ invoice, details, paper, copies }),
 *       command({ order, paper, copies }),
 *       test({ kind, paper, copies })
 *     }
 *   esta capa lo detecta y lo usa automáticamente. Si no existe,
 *   todo sigue funcionando con window.print().
 * ------------------------------------------------------------------ */
(function () {
  'use strict';

  const DB = window.POSDB;
  if (!DB) return;
  const state = DB.state;

  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (value) => String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);
  const round = (n) => Math.round(Number(n) || 0);
  const NUMBER = new Intl.NumberFormat('es-CO');
  const CURRENCY = new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  });
  const money = (value) => CURRENCY.format(round(value));
  const num = (value) => NUMBER.format(round(value));
  const METHOD_LABEL = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };
  const methodLabel = (method) => METHOD_LABEL[method] || 'Efectivo';
  const STATUS_LABEL = { pending: 'Pendiente', ready: 'Lista', delivered: 'Entregada' };

  function fmtDate(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('es-CO', { day: '2-digit', month: 'short' });
  }
  function fmtTime(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
  }
  function fmtDateTime(iso) {
    return `${fmtDate(iso)} · ${fmtTime(iso)}`;
  }

  function settings(overrides) {
    const base = state.settings || {};
    const printer = base.printer || {};
    const merged = { ...printer, ...(overrides && typeof overrides === 'object' ? overrides : {}) };
    return {
      name: String(merged.name || 'system'),
      type: ['both', 'ticket', 'command'].includes(merged.type) ? merged.type : 'both',
      paper: String(merged.paper) === '58' ? '58' : '80',
      copies: Math.min(3, Math.max(1, round(merged.copies) || 1)),
      autoTicket: Boolean(merged.autoTicket),
      autoCommand: Boolean(merged.autoCommand),
      header: String(merged.header || ''),
      footer: String(merged.footer || base.ticketFooter || '¡Gracias por su compra!')
    };
  }

  function getBridge() {
    try {
      return window.desktop && window.desktop.print && typeof window.desktop.print === 'object'
        ? window.desktop.print
        : null;
    } catch (error) {
      return null;
    }
  }

  function normalizePrinters(result) {
    const rows = Array.isArray(result) ? result : [];
    return rows
      .map((item) => {
        if (typeof item === 'string') return { id: item, name: item, isDefault: false };
        return {
          id: String(item && (item.id || item.name) || ''),
          name: String(item && (item.name || item.id) || ''),
          isDefault: Boolean(item && item.isDefault)
        };
      })
      .filter((item) => item.id && item.name);
  }

  async function listPrinters() {
    const bridge = getBridge();
    if (bridge && typeof bridge.listPrinters === 'function') {
      try {
        const rows = normalizePrinters(await bridge.listPrinters());
        if (rows.length) return rows;
      } catch (error) {
        console.warn('No se pudieron listar impresoras del puente nativo.', error);
      }
    }
    return [{
      id: 'system',
      name: 'Impresión del sistema (diálogo de Electron)',
      isDefault: true
    }];
  }

  function ticketHTML(invoice, details, overrides) {
    const company = state.company || {};
    const config = settings(overrides);
    const footer = String(config.footer || state.settings.ticketFooter || '¡Gracias por su compra!');
    const voided = invoice.status === 'voided';
    const lines = (details || []).map((detail) => `
      <div class="receipt-line">
        <div class="receipt-line-name">${esc(detail.name)}<small>${esc(detail.code || '')} · ${num(detail.quantity)} × ${esc(money(detail.price))}</small></div>
        <div class="receipt-line-total">${esc(money(detail.total))}</div>
      </div>`).join('');

    return `
      <div class="receipt">
        <div class="receipt-head">
          <div class="receipt-brand">${esc(company.name || 'Heladería Tropical')}</div>
          ${config.header ? `<div class="receipt-tagline">${esc(config.header)}</div>` : ''}
          <div class="receipt-company">
            ${company.address ? `${esc(company.address)}<br>` : ''}
            ${company.phone ? `Tel. ${esc(company.phone)}` : ''}${company.taxId ? ` · NIT ${esc(company.taxId)}` : ''}
          </div>
        </div>
        <div class="receipt-meta">
          <div class="receipt-meta-row"><span>Venta</span><strong>#${esc(invoice.number || invoice.id || '—')}</strong></div>
          <div class="receipt-meta-row"><span>Fecha</span><strong>${esc(fmtDateTime(invoice.date))}</strong></div>
          <div class="receipt-meta-row"><span>Pago</span><strong>${esc(methodLabel(invoice.paymentMethod))}</strong></div>
          ${voided ? '<div class="receipt-meta-row"><span>Estado</span><strong>ANULADA</strong></div>' : ''}
        </div>
        <div class="receipt-items">${lines}</div>
        <div class="receipt-totals">
          <div class="receipt-total-row"><span>Subtotal</span><span>${esc(money(invoice.subtotal))}</span></div>
          ${invoice.discount ? `<div class="receipt-total-row"><span>Descuento</span><span>−${esc(money(invoice.discount))}</span></div>` : ''}
          <div class="receipt-total-row"><span>IVA</span><span>${esc(money(invoice.tax))}</span></div>
          <div class="receipt-total-row is-grand"><span>Total</span><span>${esc(money(invoice.total))}</span></div>
          <div class="receipt-total-row"><span>Pagado</span><span>${esc(money(invoice.paid || invoice.total))}</span></div>
          <div class="receipt-total-row"><span>Cambio</span><span>${esc(money(invoice.change))}</span></div>
        </div>
        <div class="receipt-foot">${esc(footer)}${company.email ? `<br>${esc(company.email)}` : ''}</div>
      </div>`;
  }

  function commandHTML(order, overrides) {
    const config = settings(overrides);
    const company = state.company || {};
    const items = Array.isArray(order.items) ? order.items : [];
    const lines = items.map((item) => `
      <div class="command-sheet-line">
        <span class="command-sheet-qty">${num(item.quantity)}×</span>
        <span class="command-sheet-name">${esc(item.name)}${item.category ? `<small>${esc(item.category)}</small>` : ''}</span>
      </div>`).join('');

    return `
      <div class="command-sheet">
        <div class="command-sheet-head">
          <div>
            <div class="command-sheet-kicker">${esc(config.header || 'Cocina / barra')}</div>
            <div class="command-sheet-title">COMANDA</div>
          </div>
          <div class="command-sheet-number">#C-${String(order.number || 0).padStart(4, '0')}</div>
        </div>
        <div class="command-sheet-meta">
          <span><b>${esc(fmtTime(order.date))}</b> · ${esc(fmtDate(order.date))}</span>
          <span>${esc(STATUS_LABEL[order.status] || 'Pendiente')}</span>
        </div>
        <div class="command-sheet-items">${lines}</div>
        <div class="command-sheet-note">Sin precios · ${esc(company.name || 'Heladería Tropical')}</div>
        <div class="command-sheet-foot">${esc(config.footer || '¡Buen provecho!')}</div>
      </div>`;
  }

  async function systemPrint(html, kind, overrides) {
    const area = document.getElementById('print-area');
    if (!area) throw new Error('No se encontró la hoja de impresión.');
    const config = settings(overrides);
    const copies = config.copies;
    area.className = `print-area print-area--${config.paper}`;
    area.innerHTML = Array.from({ length: copies }, () => `<div class="print-copy">${html}</div>`).join('');

    let pageStyle = document.getElementById('print-page-style');
    if (!pageStyle) {
      pageStyle = document.createElement('style');
      pageStyle.id = 'print-page-style';
      document.head.appendChild(pageStyle);
    }
    pageStyle.textContent = `@page { size: ${config.paper}mm auto; margin: 0; }`;

    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
    } catch (error) {
      /* La impresión no debe fallar por tipografías. */
    }
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.print();
    return { ok: true, method: 'system', kind, paper: config.paper, copies };
  }

  async function printTicket(invoice, details) {
    if (!invoice) throw new Error('No hay ticket para imprimir.');
    const bridge = getBridge();
    const config = settings();
    if (bridge && typeof bridge.ticket === 'function') {
      return bridge.ticket({ invoice, details: details || null, paper: config.paper, copies: config.copies });
    }
    let data = details ? { invoice, details } : null;
    if (!data && invoice.id !== undefined) data = await DB.getInvoice(invoice.id);
    if (!data) throw new Error('No se encontró la venta para imprimir.');
    return systemPrint(ticketHTML(data.invoice, data.details), 'ticket');
  }

  async function printCommand(order) {
    if (!order) throw new Error('No hay comanda para imprimir.');
    const bridge = getBridge();
    const config = settings();
    if (bridge && typeof bridge.command === 'function') {
      return bridge.command({ order, paper: config.paper, copies: config.copies });
    }
    return systemPrint(commandHTML(order), 'command');
  }

  async function printTest(kind = 'ticket', overrides) {
    const bridge = getBridge();
    const config = settings(overrides);
    if (bridge && typeof bridge.test === 'function') {
      return bridge.test({ kind, paper: config.paper, copies: config.copies });
    }

    const now = new Date().toISOString();
    if (kind === 'command') {
      const order = {
        number: 9999,
        date: now,
        status: 'pending',
        items: [
          { name: 'Paleta de fresa', category: 'Paletas', quantity: 2 },
          { name: 'Helado de chocolate', category: 'Helados', quantity: 1 },
          { name: 'Malteada de vainilla', category: 'Malteadas', quantity: 1 }
        ]
      };
      return systemPrint(commandHTML(order), 'test-command', overrides);
    }

    const invoice = {
      number: 9999,
      date: now,
      subtotal: 13500,
      discount: 0,
      tax: 0,
      total: 13500,
      paid: 20000,
      change: 6500,
      paymentMethod: 'efectivo',
      status: 'completed'
    };
    const details = [
      { code: 'PAL001', name: 'Paleta de fresa', price: 2500, quantity: 2, total: 5000 },
      { code: 'HEL002', name: 'Helado de chocolate', price: 4000, quantity: 1, total: 4000 },
      { code: 'MAL003', name: 'Malteada de vainilla', price: 4500, quantity: 1, total: 4500 }
    ];
    return systemPrint(ticketHTML(invoice, details), 'test-ticket', overrides);
  }

  function status() {
    const bridge = getBridge();
    return {
      mode: bridge ? 'bridge' : 'system',
      bridgeAvailable: Boolean(bridge),
      label: bridge ? 'Puente nativo disponible' : 'Impresión del sistema',
      detail: bridge
        ? 'Se usará window.desktop.print.'
        : 'Se abrirá el diálogo de impresión de Electron y luego window.print().'
    };
  }

  window.Printer = {
    listPrinters,
    printTicket,
    printCommand,
    printTest,
    ticketHTML,
    commandHTML,
    status,
    settings
  };
})();
