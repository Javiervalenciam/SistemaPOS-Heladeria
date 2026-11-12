/* Heladería Tropical POS — interfaz v2.0 */
(function () {
  'use strict';

  const DB = window.POSDB;
  const state = DB ? DB.state : null;
  const APP_VERSION = '2.0.0';

  if (!DB) {
    document.body.innerHTML = '<p style="padding:24px;font-family:sans-serif">No se pudo cargar el motor de datos. Reinstala la aplicación.</p>';
    return;
  }

  /* ------------------------------------------------------------------ *
   * Estado de la interfaz
   * ------------------------------------------------------------------ */
  const UI = {
    view: 'vender',
    posSearch: '',
    posCategory: '',
    cart: [],
    discount: 0,
    method: 'efectivo',
    cash: 0,
    invSearch: '',
    invCategory: '',
    invStatus: 'all',
    salesRange: '30',
    salesPayment: '',
    salesStatus: '',
    salesSearch: '',
    salesPage: 1,
    salesPages: 1,
    reportDays: 7,
    lastReport: null,
    lastInvoice: null,
    currentInvoiceId: null,
    voidInvoiceId: null,
    stockCurrent: 0,
    closeExpected: 0,
    charts: {},
    confirmResolve: null,
    lastFocus: null,
    busy: false,
    commanded: {},
    commandFilter: 'active',
    commands: [],
    lastCommand: null,
    commandBusy: false
  };

  /* ------------------------------------------------------------------ *
   * Utilidades
   * ------------------------------------------------------------------ */
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const icon = (name, cls = 'icon') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (value) => String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);
  const round = (n) => Math.round(Number(n) || 0);
  const parseAmount = (value) => Number(String(value === null || value === undefined ? '' : value).replace(/[^\d]/g, '')) || 0;

  const CURRENCY = new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  });
  const NUMBER = new Intl.NumberFormat('es-CO');

  const money = (value) => CURRENCY.format(round(value));
  const num = (value) => NUMBER.format(round(value));

  const fmtTime = (iso) => new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
  const fmtDateShort = (iso) => new Date(iso).toLocaleDateString('es-CO', { day: '2-digit', month: 'short' });
  const fmtDateTime = (iso) => `${fmtDateShort(iso)} · ${fmtTime(iso)}`;
  const fmtDateLong = (iso) => new Date(iso).toLocaleDateString('es-CO', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  });

  const debounce = (fn, delay = 120) => {
    let timer = null;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  };

  const METHOD_LABEL = {
    efectivo: 'Efectivo',
    tarjeta: 'Tarjeta',
    transferencia: 'Transferencia'
  };
  const methodLabel = (method) => METHOD_LABEL[method] || 'Efectivo';

  const ORDER_STATUS = {
    pending: { label: 'Pendiente', badge: 'badge--warning' },
    ready: { label: 'Lista', badge: 'badge--lavender' },
    delivered: { label: 'Entregada', badge: 'badge--success' }
  };
  const orderStatusMeta = (status) => ORDER_STATUS[status] || ORDER_STATUS.pending;
  const orderNumber = (order) => `#C-${String((order && order.number) || 0).padStart(4, '0')}`;

  const statusBadge = (status) => (status === 'voided'
    ? '<span class="badge badge--danger">Anulada</span>'
    : '<span class="badge badge--success">Completada</span>');

  const emptyState = (iconName, title, text) => `
    <div class="empty">
      ${icon(iconName)}
      <strong>${esc(title)}</strong>
      <span>${esc(text)}</span>
    </div>`;

  const guard = (fn) => async (event) => {
    try {
      await fn(event);
    } catch (error) {
      console.error(error);
      toast(error && error.message ? error.message : 'Ocurrió un error inesperado.', 'error');
    }
  };

  /* ------------------------------------------------------------------ *
   * Notificaciones
   * ------------------------------------------------------------------ */
  function toast(message, type = 'success') {
    const stack = $('#toast-stack');
    if (!stack) return;
    const icons = { success: 'check', error: 'alert', warning: 'alert', info: 'receipt' };
    const el = document.createElement('div');
    el.className = `toast toast--${type}`;
    el.innerHTML = `${icon(icons[type] || 'check')}<span>${esc(message)}</span>`;
    stack.appendChild(el);
    setTimeout(() => {
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 180);
    }, 3800);
  }

  /* ------------------------------------------------------------------ *
   * Modales
   * ------------------------------------------------------------------ */
  function focusableIn(modal) {
    return $$('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])', modal)
      .filter((el) => el.offsetParent !== null || el === document.activeElement);
  }

  function openModal(id, focusSelector = null) {
    const modal = document.getElementById(id);
    if (!modal) return;
    UI.lastFocus = document.activeElement;
    modal.hidden = false;
    requestAnimationFrame(() => {
      const target = focusSelector
        ? modal.querySelector(focusSelector)
        : modal.querySelector('input:not([type="hidden"]), select, textarea') || modal.querySelector('.btn--primary') || modal;
      if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
      const selectable = ['text', 'search', 'tel', 'url', 'password', 'email'];
      if (target && typeof target.select === 'function' && target.tagName === 'INPUT' && selectable.includes(target.type)) {
        target.select();
      }
    });
  }

  function closeModal(id, force = false) {
    const modal = document.getElementById(id);
    if (!modal || modal.hidden) return;
    if (id === 'modal-sale-done' && !force) return;
    modal.hidden = true;
    if (id === 'modal-confirm' && UI.confirmResolve) {
      const resolve = UI.confirmResolve;
      UI.confirmResolve = null;
      resolve(false);
    }
    if (UI.lastFocus && document.contains(UI.lastFocus)) {
      UI.lastFocus.focus({ preventScroll: true });
      UI.lastFocus = null;
    }
  }

  function closeTopModal() {
    const modals = $$('.modal').filter((modal) => !modal.hidden);
    const top = modals[modals.length - 1];
    if (!top || top.id === 'modal-sale-done') return false;
    closeModal(top.id);
    return true;
  }

  function trapFocus(event, modal) {
    if (event.key !== 'Tab') return;
    const focusables = focusableIn(modal);
    if (!focusables.length) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function confirmDialog({
    title = '¿Continuar?',
    message = '',
    okText = 'Confirmar',
    eyebrow = 'Confirmar',
    tone = 'danger'
  } = {}) {
    if (UI.confirmResolve) {
      const previous = UI.confirmResolve;
      UI.confirmResolve = null;
      previous(false);
    }
    const titleEl = $('#confirm-title');
    const messageEl = $('#confirm-message');
    const eyebrowEl = $('#confirm-eyebrow');
    const okButton = $('#confirm-ok');
    if (titleEl) titleEl.textContent = title;
    if (messageEl) messageEl.textContent = message;
    if (eyebrowEl) eyebrowEl.textContent = eyebrow;
    if (okButton) {
      okButton.textContent = okText;
      okButton.className = `btn btn--${tone}`;
    }
    return new Promise((resolve) => {
      UI.confirmResolve = resolve;
      openModal('modal-confirm', '#confirm-cancel');
    });
  }

  function resolveConfirm(value) {
    const resolve = UI.confirmResolve;
    UI.confirmResolve = null;
    closeModal('modal-confirm', true);
    if (resolve) resolve(value);
  }

  /* ------------------------------------------------------------------ *
   * Cálculos del ticket
   * ------------------------------------------------------------------ */
  function currentSubtotal() {
    return UI.cart.reduce((sum, line) => sum + line.price * line.qty, 0);
  }

  function currentTotals() {
    return DB.computeTotals(currentSubtotal(), UI.discount, state.settings);
  }

  function renderCashChips(total) {
    const container = $('#cash-chips');
    if (!container) return;
    if (!total) {
      container.innerHTML = '';
      return;
    }
    const candidates = [
      total,
      Math.ceil(total / 1000) * 1000,
      Math.ceil(total / 2000) * 2000,
      Math.ceil(total / 5000) * 5000,
      Math.ceil(total / 10000) * 10000,
      Math.ceil(total / 20000) * 20000,
      Math.ceil(total / 50000) * 50000,
      Math.ceil(total / 100000) * 100000
    ];
    const values = Array.from(new Set(candidates.filter((value) => value >= total && value > 0)))
      .sort((a, b) => a - b)
      .slice(0, 5);
    container.innerHTML = values
      .map((value) => `<button class="chip-btn" type="button" data-cash="${value}">${esc(money(value))}</button>`)
      .join('');
  }

  function updateChange() {
    const valueEl = $('#change-due');
    const row = valueEl ? valueEl.closest('.change-row') : null;
    if (!valueEl || !row) return;
    const totals = currentTotals();
    if (!UI.cash) {
      valueEl.textContent = '—';
      row.classList.remove('is-short');
      row.classList.add('is-empty');
      return;
    }
    row.classList.remove('is-empty');
    const difference = UI.cash - totals.total;
    if (difference < 0) {
      valueEl.textContent = `Faltan ${money(-difference)}`;
      row.classList.add('is-short');
    } else {
      valueEl.textContent = money(difference);
      row.classList.remove('is-short');
    }
  }

  function renderPaymentState() {
    const segment = $('#payment-methods');
    if (segment) {
      $$('.seg-btn', segment).forEach((button) => {
        button.classList.toggle('is-active', button.dataset.method === UI.method);
      });
    }
    const cashArea = $('#cash-area');
    if (cashArea) cashArea.hidden = UI.method !== 'efectivo';

    const totals = currentTotals();
    renderCashChips(totals.total);

    const session = state.session;
    const chargeButton = $('#charge-btn');
    const chargeLabel = $('#charge-label');
    if (chargeButton) {
      chargeButton.disabled = UI.cart.length === 0 || !session || UI.busy;
    }
    if (chargeLabel) {
      if (!session) chargeLabel.textContent = 'Abre la caja para cobrar';
      else if (!UI.cart.length) chargeLabel.textContent = 'Cobrar';
      else chargeLabel.textContent = `Cobrar ${money(totals.total)}`;
    }
    const notice = $('#ticket-session-notice');
    if (notice) notice.hidden = Boolean(session);

    updateChange();
  }

  function renderTicket() {
    const container = $('#ticket-lines');
    if (!container) return;

    if (!UI.cart.length) {
      container.innerHTML = emptyState('register', 'Ticket vacío', 'Toca un producto o escanea un código para empezar.');
    } else {
      container.innerHTML = UI.cart.map((line) => `
        <div class="ticket-line" data-product="${line.productId}">
          <div class="line-main">
            <span class="line-name">${esc(line.name)}</span>
            <span class="line-unit">${esc(money(line.price))} c/u</span>
          </div>
          <div class="line-controls">
            <button class="qty-btn" type="button" data-ticket-action="dec" data-product="${line.productId}" aria-label="Quitar una unidad de ${esc(line.name)}">${icon('minus')}</button>
            <span class="qty-value">${line.qty}</span>
            <button class="qty-btn" type="button" data-ticket-action="inc" data-product="${line.productId}" aria-label="Agregar una unidad de ${esc(line.name)}">${icon('plus')}</button>
            <button class="line-remove" type="button" data-ticket-action="remove" data-product="${line.productId}" aria-label="Quitar ${esc(line.name)} del ticket">${icon('trash')}</button>
          </div>
          <span class="line-total">${esc(money(line.price * line.qty))}</span>
        </div>
      `).join('');
    }

    const totals = currentTotals();
    const setText = (selector, value) => {
      const el = $(selector);
      if (el) el.textContent = value;
    };
    setText('#sum-subtotal', money(totals.subtotal));
    setText('#sum-discount', `−${money(totals.discount)}`);
    setText('#sum-tax-rate', `${num(totals.rate * 100)}%`);
    setText('#sum-tax', money(totals.tax));
    setText('#sum-total', money(totals.total));

    const discountRow = $('#sum-discount-row');
    if (discountRow) discountRow.hidden = totals.discount <= 0;

    renderPaymentState();
    renderCommandChrome();
  }

  function addToCart(productId, tileElement = null) {
    const product = DB.getProduct(productId);
    if (!product) return;
    if (product.active === false) {
      toast('Ese producto está desactivado.', 'warning');
      return;
    }
    const stock = Number(product.stock) || 0;
    if (stock <= 0) {
      toast(`"${product.name}" está agotado.`, 'warning');
      return;
    }
    const existing = UI.cart.find((line) => line.productId === product.id);
    const currentQty = existing ? existing.qty : 0;
    if (currentQty + 1 > stock) {
      toast(`Solo hay ${stock} unidad(es) de "${product.name}".`, 'warning');
      return;
    }
    if (existing) {
      existing.qty += 1;
    } else {
      UI.cart.push({
        productId: product.id,
        code: product.code,
        name: product.name,
        category: product.category || '',
        price: Number(product.price) || 0,
        qty: 1
      });
    }
    if (tileElement) {
      tileElement.classList.add('is-added');
      setTimeout(() => tileElement.classList.remove('is-added'), 320);
    }
    renderTicket();
    if (state.settings.printer && state.settings.printer.autoCommand) {
      maybeAutoCommand();
    }
  }

  function changeCartQuantity(productId, delta) {
    const line = UI.cart.find((item) => item.productId === Number(productId));
    if (!line) return;
    const product = DB.getProduct(productId);
    const stock = product ? Number(product.stock) || 0 : 0;
    const next = line.qty + delta;
    if (next <= 0) {
      removeCartLine(productId);
      return;
    }
    if (next > stock) {
      toast(`Solo hay ${stock} unidad(es) disponibles.`, 'warning');
      return;
    }
    line.qty = next;
    reconcileCommanded();
    renderTicket();
  }

  function removeCartLine(productId) {
    UI.cart = UI.cart.filter((line) => line.productId !== Number(productId));
    delete UI.commanded[Number(productId)];
    renderTicket();
  }

  function clearCart(showMessage = false) {
    UI.cart = [];
    UI.discount = 0;
    UI.cash = 0;
    UI.commanded = {};
    const cashInput = $('#cash-received');
    if (cashInput) cashInput.value = '';
    renderTicket();
    if (showMessage) toast('Ticket vacío.', 'info');
  }

  async function startNewSale() {
    if (UI.cart.length) {
      const ok = await confirmDialog({
        title: '¿Vaciar el ticket?',
        message: 'Se quitarán los productos y el descuento de la venta en curso.',
        okText: 'Vaciar ticket',
        eyebrow: 'Nueva venta'
      });
      if (!ok) return;
    }
    clearCart();
    focusPosSearch();
  }

  /* ------------------------------------------------------------------ *
   * Caja: sesión y cabecera
   * ------------------------------------------------------------------ */
  async function updateSessionChrome() {
    const session = state.session;
    const chip = $('#session-chip');
    const chipText = $('#session-chip-text');
    const sidebarState = $('#sidebar-cash-state');
    const sidebarExpected = $('#sidebar-cash-expected');
    const notice = $('#ticket-session-notice');

    if (chip) chip.classList.toggle('is-closed', !session);
    if (chip) chip.classList.toggle('is-open', Boolean(session));
    if (chipText) chipText.textContent = session ? 'Caja abierta' : 'Caja cerrada';
    if (sidebarState) sidebarState.textContent = session ? 'Caja abierta' : 'Caja cerrada';
    if (notice) notice.hidden = Boolean(session);

    if (sidebarExpected) {
      if (session) {
        const summary = await DB.getSessionSummary();
        sidebarExpected.textContent = `${money(summary ? summary.expected : 0)} en efectivo`;
      } else {
        sidebarExpected.textContent = '$0 en efectivo';
      }
    }
    renderPaymentState();
  }

  /* ------------------------------------------------------------------ *
   * Navegación
   * ------------------------------------------------------------------ */
  const VIEW_META = {
    vender: { title: 'Vender', subtitle: 'F2 buscar · F8 comanda · F9 efectivo · F12 cobrar' },
    comandas: { title: 'Comandas', subtitle: 'Pendientes, listas y entregadas de cocina y barra' },
    resumen: { title: 'Resumen', subtitle: 'Cómo va el día de hoy' },
    caja: { title: 'Caja', subtitle: 'Apertura, movimientos y cierre del turno' },
    inventario: { title: 'Inventario', subtitle: 'Productos, precios y existencias' },
    ventas: { title: 'Ventas', subtitle: 'Historial de tickets y anulaciones' },
    reportes: { title: 'Reportes', subtitle: 'Ventas, margen y productos más vendidos' },
    impresion: { title: 'Impresión', subtitle: 'Tickets, comandas y papel térmico' },
    ajustes: { title: 'Ajustes', subtitle: 'Empresa, impuestos y respaldos' }
  };

  async function navigate(view, { updateHash = true } = {}) {
    if (!VIEW_META[view]) view = 'vender';
    UI.view = view;

    $$('.nav-item').forEach((link) => {
      const active = link.dataset.view === view;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });

    $$('.view').forEach((section) => {
      section.classList.toggle('is-active', section.dataset.view === view);
      if (section.dataset.view === view) section.scrollTop = 0;
    });

    const meta = VIEW_META[view];
    const title = $('#view-title');
    const subtitle = $('#view-subtitle');
    if (title) title.textContent = meta.title;
    if (subtitle) subtitle.textContent = meta.subtitle;

    closeSidebar();
    if (updateHash) {
      try {
        history.replaceState(null, '', `#${view}`);
      } catch (error) {
        /* file:// en algunos equipos bloquea replaceState */
      }
    }

    await renderView(view);
  }

  async function renderView(view) {
    switch (view) {
      case 'vender':
        renderPos();
        break;
      case 'comandas':
        await renderComandas();
        break;
      case 'resumen':
        await renderDashboard();
        break;
      case 'caja':
        await renderCash();
        break;
      case 'inventario':
        syncCategoryFilters();
        renderInventory();
        break;
      case 'ventas':
        await renderSales();
        break;
      case 'reportes':
        await renderReports();
        break;
      case 'impresion':
        await renderPrinterSettings();
        break;
      case 'ajustes':
        renderSettings();
        break;
      default:
        renderPos();
    }
  }

  async function refreshAndRender() {
    await DB.refresh();
    await updateSessionChrome();
    await renderView(UI.view);
  }

  function closeSidebar() {
    const shell = $('#app-shell');
    const scrim = $('#sidebar-scrim');
    const menu = $('#menu-btn');
    if (shell) shell.classList.remove('sidebar-open');
    if (scrim) scrim.hidden = true;
    if (menu) menu.setAttribute('aria-expanded', 'false');
  }

  function toggleSidebar() {
    const shell = $('#app-shell');
    const scrim = $('#sidebar-scrim');
    const menu = $('#menu-btn');
    if (!shell) return;
    const open = !shell.classList.contains('sidebar-open');
    shell.classList.toggle('sidebar-open', open);
    if (scrim) scrim.hidden = !open;
    if (menu) menu.setAttribute('aria-expanded', String(open));
  }

  /* ------------------------------------------------------------------ *
   * Vender
   * ------------------------------------------------------------------ */
  function renderPosCategories() {
    const container = $('#pos-categories');
    if (!container) return;
    const categories = state.categories.map((category) => category.name);
    const chips = [`<button class="cat-chip ${UI.posCategory ? '' : 'is-active'}" type="button" data-category="">Todas</button>`]
      .concat(categories.map((name) => `<button class="cat-chip ${UI.posCategory === name ? 'is-active' : ''}" type="button" data-category="${esc(name)}">${esc(name)}</button>`));
    container.innerHTML = chips.join('');
  }

  function renderPosGrid() {
    const grid = $('#pos-grid');
    if (!grid) return;
    let products = DB.sellableProducts(UI.posSearch);
    if (UI.posCategory) {
      products = products.filter((product) => product.category === UI.posCategory);
    }

    if (!products.length) {
      grid.innerHTML = emptyState(
        'search',
        UI.posSearch ? 'Sin resultados' : 'No hay productos disponibles',
        UI.posSearch
          ? 'Prueba con otro nombre o código, o cambia de categoría.'
          : 'Agrega productos en Inventario para empezar a vender.'
      );
      return;
    }

    const minStock = Number(state.settings.stockMin) || 0;
    grid.innerHTML = products.map((product) => {
      const stock = Number(product.stock) || 0;
      const low = stock <= (product.minStock !== null && product.minStock !== undefined ? Number(product.minStock) : minStock);
      return `
        <button class="product-tile" type="button" data-add="${product.id}" title="${esc(product.name)} — ${esc(money(product.price))}">
          <span class="tile-top">
            <span class="tile-cat">${esc(product.category || 'Sin categoría')}</span>
            <span class="tile-stock ${low ? 'is-low' : ''}">${stock}</span>
          </span>
          <span class="tile-name">${esc(product.name)}</span>
          <span class="tile-foot">
            <span class="tile-price">${esc(money(product.price))}</span>
            <span class="tile-code">${esc(product.code)}</span>
          </span>
        </button>`;
    }).join('');
  }

  function renderPos() {
    renderPosCategories();
    renderPosGrid();
    renderTicket();
  }

  function focusPosSearch() {
    if (UI.view !== 'vender') {
      navigate('vender').then(() => {
        const input = $('#pos-search');
        if (input) input.focus();
      });
      return;
    }
    const input = $('#pos-search');
    if (input) input.focus();
  }

  function addFirstSearchMatch() {
    const input = $('#pos-search');
    if (!input) return;
    const term = input.value.trim();
    if (!term) return;
    const pool = DB.sellableProducts('');
    const exact = pool.find((product) => String(product.code).toLowerCase() === term.toLowerCase());
    const target = exact || DB.sellableProducts(term)[0];
    if (!target) {
      toast('No se encontró ese producto.', 'warning');
      return;
    }
    addToCart(target.id);
    input.value = '';
    UI.posSearch = '';
    renderPosGrid();
    input.focus();
  }

  async function chargeSale() {
    if (UI.busy) return;
    if (!UI.cart.length) {
      toast('Agrega al menos un producto al ticket.', 'warning');
      focusPosSearch();
      return;
    }
    if (!state.session) {
      toast('Abre la caja antes de cobrar.', 'error');
      openCashOpenModal();
      return;
    }

    const totals = currentTotals();
    let paid = UI.method === 'efectivo' ? UI.cash : totals.total;
    if (UI.method === 'efectivo' && paid === 0) paid = totals.total;
    if (UI.method === 'efectivo' && paid < totals.total) {
      toast(`Faltan ${money(totals.total - paid)} para completar el pago.`, 'error');
      const input = $('#cash-received');
      if (input) input.focus();
      return;
    }

    UI.busy = true;
    const button = $('#charge-btn');
    if (button) button.disabled = true;

    try {
      const invoice = await DB.createSale({
        items: UI.cart.map((line) => ({
          productId: line.productId,
          name: line.name,
          price: line.price,
          quantity: line.qty
        })),
        discount: UI.discount,
        paymentMethod: UI.method,
        paid
      });

      UI.lastInvoice = invoice;
      UI.cart = [];
      UI.discount = 0;
      UI.cash = 0;
      UI.commanded = {};
      const cashInput = $('#cash-received');
      if (cashInput) cashInput.value = '';

      await DB.refresh();
      await updateSessionChrome();
      renderPos();
      showSaleDone(invoice);
      if (state.settings.printer && state.settings.printer.autoTicket) {
        setTimeout(() => {
          printInvoiceById(invoice.id).catch((error) => {
            console.error(error);
            toast('No se pudo abrir la impresión automática del ticket.', 'warning');
          });
        }, 420);
      }
    } catch (error) {
      console.error(error);
      toast(error.message || 'No se pudo completar la venta.', 'error');
      await DB.refresh();
      renderPos();
      await updateSessionChrome();
    } finally {
      UI.busy = false;
      renderPaymentState();
    }
  }

  function showSaleDone(invoice) {
    const total = $('#sale-done-total');
    const method = $('#sale-done-method');
    const number = $('#sale-done-number');
    const changeBlock = $('#sale-done-change');
    const changeValue = $('#sale-done-change-value');
    if (total) total.textContent = money(invoice.total);
    if (method) method.textContent = methodLabel(invoice.paymentMethod);
    if (number) number.textContent = `Venta #${invoice.number}`;
    if (changeBlock) changeBlock.hidden = invoice.paymentMethod !== 'efectivo' || !invoice.change;
    if (changeValue) changeValue.textContent = money(invoice.change);
    openModal('modal-sale-done', '#new-sale-btn');
  }

  /* ------------------------------------------------------------------ *
   * Comandas de cocina
   * ------------------------------------------------------------------ */
  function pendingCommandItems() {
    return UI.cart
      .map((line) => {
        const sent = Number(UI.commanded[line.productId]) || 0;
        const quantity = Math.max(0, Number(line.qty) - sent);
        if (!quantity) return null;
        return {
          productId: line.productId,
          name: line.name,
          category: line.category || '',
          quantity
        };
      })
      .filter(Boolean);
  }

  function pendingCommandUnits() {
    return pendingCommandItems().reduce((sum, item) => sum + item.quantity, 0);
  }

  function reconcileCommanded() {
    const ids = new Set(UI.cart.map((line) => Number(line.productId)));
    Object.keys(UI.commanded).forEach((key) => {
      if (!ids.has(Number(key))) delete UI.commanded[key];
    });
    UI.cart.forEach((line) => {
      const sent = Number(UI.commanded[line.productId]) || 0;
      UI.commanded[line.productId] = Math.min(sent, Number(line.qty) || 0);
    });
  }

  function renderCommandChrome() {
    const pending = pendingCommandItems();
    const units = pending.reduce((sum, item) => sum + item.quantity, 0);
    const busy = UI.commandBusy || !units;

    const pendingCount = $('#command-pending-count');
    if (pendingCount) {
      pendingCount.textContent = num(units);
      pendingCount.classList.toggle('is-empty', units === 0);
    }

    const hint = $('#command-last-hint');
    if (hint) {
      hint.textContent = UI.lastCommand
        ? `Última ${orderNumber(UI.lastCommand)} · ${fmtTime(UI.lastCommand.date)}`
        : 'Cocina / barra';
    }

    ['#send-command-btn', '#send-command-view-btn', '#send-command-side-btn'].forEach((selector) => {
      const button = $(selector);
      if (button) button.disabled = busy;
    });

    const cartCount = $('#command-cart-count');
    if (cartCount) cartCount.textContent = `${num(units)} ítem(s) nuevos`;

    const cart = $('#command-cart');
    if (cart) {
      if (!UI.cart.length) {
        cart.innerHTML = `<div class="command-cart-empty">${icon('command')}<span>Agrega productos al ticket para preparar una comanda.</span></div>`;
      } else {
        cart.innerHTML = UI.cart.map((line) => {
          const sent = Number(UI.commanded[line.productId]) || 0;
          const fresh = Math.max(0, Number(line.qty) - sent);
          return `
            <div class="command-cart-line">
              <span class="command-cart-qty">${num(line.qty)}×</span>
              <div class="command-cart-main">
                <strong>${esc(line.name)}</strong>
                <small>${esc(line.category || 'Sin categoría')}</small>
              </div>
              <span class="command-cart-state ${fresh ? 'is-new' : 'is-sent'}">${fresh ? `${num(fresh)} nueva(s)` : 'Enviada'}</span>
            </div>`;
        }).join('');
      }
    }
  }

  function updateCommandBadge(orders) {
    const active = (orders || []).filter((order) => order.status === 'pending' || order.status === 'ready');
    const badge = $('#nav-command-count');
    if (!badge) return;
    badge.hidden = active.length === 0;
    badge.textContent = String(active.length);
    badge.setAttribute('aria-label', `${active.length} comanda(s) activa(s)`);
  }

  async function refreshCommandBadge() {
    try {
      const orders = await DB.listOrders({ limit: 200 });
      updateCommandBadge(orders);
    } catch (error) {
      console.error(error);
    }
  }

  function openCommandModal(order) {
    UI.lastCommand = order;
    const number = $('#command-modal-number');
    const content = $('#command-modal-content');
    if (number) number.textContent = orderNumber(order);
    if (content) {
      content.innerHTML = window.Printer
        ? window.Printer.commandHTML(order)
        : `<p class="muted">Comanda ${esc(orderNumber(order))} con ${esc(String(order.items.length))} ítem(s).</p>`;
    }
    openModal('modal-command', '#print-command-btn');
  }

  async function sendCommand({ auto = false } = {}) {
    if (UI.commandBusy) return null;
    const items = pendingCommandItems();
    if (!items.length) {
      if (!auto) toast('No hay ítems nuevos para enviar a cocina.', 'info');
      return null;
    }

    UI.commandBusy = true;
    renderCommandChrome();
    try {
      const order = await DB.createOrder({ items });
      items.forEach((item) => {
        const line = UI.cart.find((entry) => Number(entry.productId) === Number(item.productId));
        if (line) UI.commanded[item.productId] = line.qty;
      });
      UI.lastCommand = order;
      renderCommandChrome();
      updateCommandBadge(await DB.listOrders({ limit: 200 }));

      if (auto) {
        toast(`Comanda ${orderNumber(order)} enviada a cocina.`, 'success');
        if (window.Printer) {
          try {
            await window.Printer.printCommand(order);
          } catch (error) {
            console.error(error);
            toast('La comanda se guardó, pero no se pudo abrir la impresión.', 'warning');
          }
        }
      } else {
        openCommandModal(order);
        if (UI.view === 'comandas') await renderComandas();
      }
      return order;
    } catch (error) {
      console.error(error);
      toast(error.message || 'No se pudo enviar la comanda.', 'error');
      return null;
    } finally {
      UI.commandBusy = false;
      renderCommandChrome();
    }
  }

  function maybeAutoCommand() {
    if (UI.commandBusy) return;
    if (!pendingCommandItems().length) return;
    sendCommand({ auto: true });
  }

  function commandItemsHTML(order) {
    const items = Array.isArray(order.items) ? order.items : [];
    return items.map((item) => `
      <div class="command-item">
        <span class="command-item-qty">${num(item.quantity)}×</span>
        <span class="command-item-name">${esc(item.name)}</span>
        ${item.category ? `<span class="command-item-cat">${esc(item.category)}</span>` : ''}
      </div>`).join('');
  }

  function commandCardHTML(order) {
    const meta = orderStatusMeta(order.status);
    const when = fmtDateTime(order.date);
    return `
      <article class="command-card command-card--${esc(order.status)}" data-order-id="${order.id}">
        <header class="command-card-head">
          <span class="command-number">${esc(orderNumber(order))}</span>
          <span class="badge ${meta.badge}">${esc(meta.label)}</span>
          <time class="command-time" datetime="${esc(order.date)}">${esc(fmtTime(order.date))}</time>
        </header>
        <div class="command-card-items">${commandItemsHTML(order)}</div>
        <footer class="command-card-foot">
          <span class="command-card-meta">${esc(when)}${order.invoiceId ? ' · Venta vinculada' : ''}</span>
          <div class="command-actions">
            ${order.status === 'pending' ? `<button class="btn btn--sm btn--mint" type="button" data-order-action="ready" data-id="${order.id}">${icon('check', 'icon icon--sm')} Lista</button>` : ''}
            ${order.status === 'ready' ? `<button class="btn btn--sm btn--mint" type="button" data-order-action="delivered" data-id="${order.id}">${icon('check', 'icon icon--sm')} Entregar</button>` : ''}
            <button class="row-btn" type="button" data-order-action="print" data-id="${order.id}" title="Reimprimir comanda" aria-label="Reimprimir comanda ${esc(orderNumber(order))}">${icon('print')}</button>
          </div>
        </footer>
      </article>`;
  }

  async function renderComandas() {
    let orders = [];
    try {
      orders = await DB.listOrders({ limit: 200 });
    } catch (error) {
      console.error(error);
      toast('No se pudieron cargar las comandas.', 'error');
    }
    UI.commands = orders;

    const today = new Date().toDateString();
    const pending = orders.filter((order) => order.status === 'pending');
    const ready = orders.filter((order) => order.status === 'ready');
    const deliveredToday = orders.filter((order) => order.status === 'delivered'
      && new Date(order.updatedAt || order.date).toDateString() === today);

    const set = (selector, value) => {
      const el = $(selector);
      if (el) el.textContent = value;
    };
    set('#cmd-stat-pending', num(pending.length));
    set('#cmd-stat-ready', num(ready.length));
    set('#cmd-stat-delivered', num(deliveredToday.length));
    const last = orders[0];
    set('#cmd-stat-last', last ? orderNumber(last) : '—');
    set('#cmd-stat-last-foot', last
      ? `${fmtTime(last.date)} · ${num(last.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0))} ítem(s)`
      : 'Aún no se han enviado comandas');

    const filter = UI.commandFilter;
    let visible = orders;
    if (filter === 'active') visible = orders.filter((order) => order.status === 'pending' || order.status === 'ready');
    if (filter === 'pending') visible = pending;
    if (filter === 'ready') visible = ready;
    if (filter === 'delivered') visible = orders.filter((order) => order.status === 'delivered');

    const rank = { pending: 0, ready: 1, delivered: 2 };
    visible = visible.slice().sort((a, b) => (rank[a.status] - rank[b.status]) || (new Date(b.date) - new Date(a.date)));

    const count = $('#command-count');
    if (count) count.textContent = String(visible.length);
    const list = $('#command-list');
    if (list) {
      if (!visible.length) {
        const title = filter === 'active' ? 'Sin comandas activas' : 'Sin comandas en este filtro';
        list.innerHTML = emptyState(
          'command',
          title,
          'Envía el ticket actual a cocina o barra para verlo aquí. Cada comanda conserva su número, hora y estado.'
        );
      } else {
        list.innerHTML = visible.map(commandCardHTML).join('');
      }
    }

    $$('#command-filter .seg-btn').forEach((button) => {
      const active = button.dataset.orderFilter === filter;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });

    updateCommandBadge(orders);
    renderCommandChrome();
  }

  async function changeOrderStatus(orderId, status) {
    try {
      await DB.updateOrderStatus(orderId, status);
      await renderComandas();
      toast(status === 'ready' ? 'Comanda marcada como lista.' : 'Comanda marcada como entregada.', 'success');
    } catch (error) {
      console.error(error);
      toast(error.message || 'No se pudo actualizar la comanda.', 'error');
    }
  }

  async function printOrderById(orderId) {
    try {
      const order = UI.commands.find((row) => Number(row.id) === Number(orderId)) || await DB.getOrder(orderId);
      if (!order) {
        toast('La comanda ya no existe.', 'error');
        return;
      }
      if (!window.Printer) {
        toast('La capa de impresión no está disponible.', 'error');
        return;
      }
      toast('Abriendo el diálogo de impresión…', 'info');
      await window.Printer.printCommand(order);
    } catch (error) {
      console.error(error);
      toast('No se pudo imprimir la comanda.', 'error');
    }
  }

  /* ------------------------------------------------------------------ *
   * Impresión
   * ------------------------------------------------------------------ */
  function printerDraft() {
    return {
      name: $('#printer-name') ? $('#printer-name').value : 'system',
      type: $('#printer-type') ? $('#printer-type').value : 'both',
      paper: $('#printer-paper') ? $('#printer-paper').value : '80',
      copies: $('#printer-copies') ? Number($('#printer-copies').value) || 1 : 1,
      autoTicket: $('#printer-auto-ticket') ? $('#printer-auto-ticket').checked : false,
      autoCommand: $('#printer-auto-command') ? $('#printer-auto-command').checked : false,
      header: $('#printer-header') ? $('#printer-header').value : '',
      footer: $('#printer-footer') ? $('#printer-footer').value : ''
    };
  }

  function renderPrinterPreview() {
    const preview = $('#printer-preview');
    if (!preview) return;
    const draft = printerDraft();
    const kind = $('#print-test-kind') ? $('#print-test-kind').value : 'ticket';
    preview.className = `paper-preview paper-preview--${draft.paper}`;

    const demoInvoice = {
      number: 1042,
      date: new Date().toISOString(),
      subtotal: 13500,
      discount: 500,
      tax: 0,
      total: 13000,
      paid: 20000,
      change: 7000,
      paymentMethod: 'efectivo',
      status: 'completed'
    };
    const demoDetails = [
      { code: 'PAL001', name: 'Paleta de fresa', price: 2500, quantity: 2, total: 5000 },
      { code: 'HEL002', name: 'Helado de chocolate', price: 4000, quantity: 1, total: 4000 },
      { code: 'MAL003', name: 'Malteada de vainilla', price: 4500, quantity: 1, total: 4500 }
    ];
    const demoOrder = {
      number: 1042,
      date: new Date().toISOString(),
      status: 'pending',
      items: [
        { name: 'Paleta de fresa', category: 'Paletas', quantity: 2 },
        { name: 'Helado de chocolate', category: 'Helados', quantity: 1 },
        { name: 'Malteada de vainilla', category: 'Malteadas', quantity: 1 }
      ]
    };

    if (window.Printer) {
      preview.innerHTML = kind === 'command'
        ? window.Printer.commandHTML(demoOrder, draft)
        : window.Printer.ticketHTML(demoInvoice, demoDetails, draft);
    }

    const size = $('#print-preview-size');
    if (size) size.textContent = `${draft.paper} mm · ${kind === 'command' ? 'Comanda' : 'Ticket'}`;
  }

  async function renderPrinterSettings() {
    const printer = state.settings.printer || {};
    let printers = [{ id: 'system', name: 'Impresión del sistema (diálogo de Electron)', isDefault: true }];
    if (window.Printer) {
      try {
        const found = await window.Printer.listPrinters();
        if (found.length) printers = found;
      } catch (error) {
        console.error(error);
      }
    }

    const select = $('#printer-name');
    if (select) {
      const saved = String(printer.name || 'system');
      const names = printers.map((item) => item.id);
      if (saved && !names.includes(saved)) {
        printers.push({ id: saved, name: `Guardada: ${saved}`, isDefault: false });
      }
      select.innerHTML = printers.map((item) => `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('');
      const preferred = printers.find((item) => item.id === saved) || printers.find((item) => item.isDefault) || printers[0];
      select.value = preferred ? preferred.id : 'system';
    }

    const setValue = (selector, value) => {
      const el = $(selector);
      if (el) el.value = value;
    };
    setValue('#printer-type', printer.type || 'both');
    setValue('#printer-paper', printer.paper || '80');
    setValue('#printer-copies', String(printer.copies || 1));
    setValue('#printer-header', printer.header || '');
    setValue('#printer-footer', printer.footer || '');
    const autoTicket = $('#printer-auto-ticket');
    if (autoTicket) autoTicket.checked = Boolean(printer.autoTicket);
    const autoCommand = $('#printer-auto-command');
    if (autoCommand) autoCommand.checked = Boolean(printer.autoCommand);

    const status = window.Printer ? window.Printer.status() : { bridgeAvailable: false, detail: 'Capa de impresión no disponible.' };
    const hint = $('#printer-hint');
    if (hint) hint.textContent = `${status.detail} La selección se guarda como preferencia.`;
    const bridge = $('#printer-bridge-status');
    if (bridge) {
      bridge.textContent = status.bridgeAvailable
        ? 'Estado del puente nativo: disponible. La capa Printer usará window.desktop.print.'
        : 'Estado del puente nativo: no disponible. Se usará el diálogo del sistema y window.print().';
    }

    renderPrinterPreview();
  }

  async function savePrinterSettings() {
    const button = $('#save-printer-btn');
    if (button) button.disabled = true;
    try {
      await DB.savePrintSettings(printerDraft());
      renderPrinterPreview();
      toast('Configuración de impresión guardada.', 'success');
    } catch (error) {
      console.error(error);
      toast(error.message || 'No se pudo guardar la impresión.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function printPrinterTest() {
    if (!window.Printer) {
      toast('La capa de impresión no está disponible.', 'error');
      return;
    }
    const kind = $('#print-test-kind') ? $('#print-test-kind').value : 'ticket';
    const button = $('#print-test-btn');
    if (button) button.disabled = true;
    try {
      toast('Abriendo el diálogo de impresión…', 'info');
      await window.Printer.printTest(kind, printerDraft());
    } catch (error) {
      console.error(error);
      toast('No se pudo abrir la impresión de prueba.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  /* ------------------------------------------------------------------ *
   * Resumen
   * ------------------------------------------------------------------ */
  async function renderDashboard() {
    const data = await DB.getDashboard();
    const set = (selector, value) => {
      const el = $(selector);
      if (el) el.textContent = value;
    };
    set('#dash-sales', money(data.sales));
    set('#dash-sales-foot', `${num(data.tickets)} venta(s) completada(s)${data.voided ? ` · ${num(data.voided)} anulada(s)` : ''}`);
    set('#dash-tickets', num(data.tickets));
    set('#dash-tickets-foot', data.tickets ? 'Hoy' : 'Sin ventas todavía');
    set('#dash-average', money(data.average));
    set('#dash-cash', state.session ? money(data.cashExpected) : '—');
    set('#dash-cash-foot', state.session ? 'En la caja abierta' : 'Abre la caja para verlo');

    const recent = $('#recent-sales');
    if (recent) {
      if (!data.recent.length) {
        recent.innerHTML = emptyState('receipt', 'Aún no hay ventas', 'Las ventas de hoy aparecerán aquí.');
      } else {
        recent.innerHTML = data.recent.map((invoice) => `
          <div class="mini-row">
            <div class="mini-main">
              <span class="mini-title">Venta #${invoice.number}${invoice.status === 'voided' ? ' · anulada' : ''}</span>
              <span class="mini-sub">${esc(fmtDateTime(invoice.date))} · ${esc(methodLabel(invoice.paymentMethod))}</span>
            </div>
            <span class="mini-amount ${invoice.status === 'voided' ? 'mini-amount--void' : ''}">${esc(money(invoice.total))}</span>
            <button class="mini-action" type="button" data-view-invoice="${invoice.id}" aria-label="Ver venta ${invoice.number}" title="Ver ticket">${icon('eye')}</button>
          </div>
        `).join('');
      }
    }

    const lowStockAll = state.products
      .filter((product) => product.active !== false && ['low', 'out'].includes(DB.stockStatus(product)))
      .sort((a, b) => Number(a.stock) - Number(b.stock));
    set('#dash-low-count', num(lowStockAll.length));
    const lowStock = lowStockAll.slice(0, 6);

    const lowList = $('#dash-low-stock');
    if (lowList) {
      if (!lowStock.length) {
        lowList.innerHTML = emptyState('check', 'Todo en orden', 'Ningún producto está por debajo del stock mínimo.');
      } else {
        lowList.innerHTML = lowStock.map((product) => {
          const status = DB.stockStatus(product);
          const label = status === 'out' ? 'Agotado' : `${product.stock} unidades`;
          return `
            <div class="mini-row">
              <div class="mini-main">
                <span class="mini-title">${esc(product.name)}</span>
                <span class="mini-sub">${esc(product.code)} · ${esc(product.category)}</span>
              </div>
              <span class="badge ${status === 'out' ? 'badge--danger' : 'badge--warning'}">${esc(label)}</span>
              <button class="mini-action" type="button" data-stock="${product.id}" aria-label="Reponer ${esc(product.name)}" title="Ajustar stock">${icon('box')}</button>
            </div>`;
        }).join('');
      }
    }
  }

  /* ------------------------------------------------------------------ *
   * Caja
   * ------------------------------------------------------------------ */
  function diffMeta(difference) {
    const value = Number(difference) || 0;
    if (value === 0) return { label: 'Cuadra', cls: 'is-ok' };
    if (value > 0) return { label: `Sobra ${money(value)}`, cls: 'is-bad' };
    return { label: `Falta ${money(-value)}`, cls: 'is-bad' };
  }

  function cashLedgerHTML(summary) {
    const entries = [{
      date: summary.session.openedAt,
      label: 'Apertura de caja',
      sub: `${fmtTime(summary.session.openedAt)}${summary.session.note ? ` · ${summary.session.note}` : ''}`,
      amount: summary.session.openingAmount,
      type: 'in'
    }];
    summary.invoices
      .filter((invoice) => invoice.paymentMethod === 'efectivo')
      .forEach((invoice) => {
        entries.push({
          date: invoice.date,
          label: `Venta #${invoice.number}`,
          sub: `${fmtTime(invoice.date)} · Efectivo`,
          amount: invoice.total,
          type: 'in'
        });
      });
    summary.movements.forEach((movement) => {
      entries.push({
        date: movement.date,
        label: movement.type === 'in' ? 'Ingreso de efectivo' : 'Retiro de efectivo',
        sub: `${fmtTime(movement.date)}${movement.note ? ` · ${movement.note}` : ''}`,
        amount: movement.amount,
        type: movement.type
      });
    });
    entries.sort((a, b) => new Date(b.date) - new Date(a.date));
    const visible = entries.slice(0, 40);

    if (!visible.length) {
      return emptyState('cash', 'Sin movimientos', 'Los cobros en efectivo y los ajustes aparecerán aquí.');
    }

    return `<div class="ledger">${visible.map((entry) => `
      <div class="ledger-row">
        <span class="ledger-icon ${entry.type === 'out' ? 'is-out' : 'is-in'}">${icon(entry.type === 'out' ? 'minus' : 'plus')}</span>
        <div class="ledger-main">
          <strong>${esc(entry.label)}</strong>
          <span>${esc(entry.sub)}</span>
        </div>
        <span class="ledger-amount ${entry.type === 'out' ? 'is-out' : 'is-in'}">${entry.type === 'out' ? '−' : '+'}${esc(money(entry.amount))}</span>
      </div>`).join('')}</div>`;
  }

  function sessionHistoryHTML(sessions, currentSummary) {
    if (!sessions.length) {
      return emptyState('cash', 'Sin turnos todavía', 'Abre la caja para registrar el primer turno.');
    }
    return `<div class="cash-history-list">${sessions.map((session) => {
      const isOpen = session.status === 'open';
      const difference = diffMeta(session.difference);
      const detail = isOpen
        ? `Abierta ${fmtDateTime(session.openedAt)}${currentSummary ? ` · ${currentSummary.tickets} venta(s)` : ''}`
        : `${fmtDateTime(session.openedAt)} → ${fmtDateTime(session.closedAt)} · Contado ${money(session.countedAmount)}`;
      return `
        <div class="history-row">
          <div class="history-main">
            <strong>${isOpen ? 'Turno en curso' : `Turno del ${esc(fmtDateShort(session.openedAt))}`}</strong>
            <span>${esc(detail)}</span>
            <span class="history-diff ${isOpen ? 'is-ok' : difference.cls}">${isOpen ? 'En curso' : esc(difference.label)}</span>
          </div>
          <span class="history-total">${isOpen ? '—' : esc(money(session.expectedAmount))}</span>
        </div>`;
    }).join('')}</div>`;
  }

  async function renderCash() {
    const container = $('#cash-view');
    if (!container) return;
    const summary = await DB.getSessionSummary();
    const sessions = await DB.listSessions(10);

    if (!summary) {
      container.innerHTML = `
        <div class="cash-hero">
          <div class="cash-hero-main">
            <span class="cash-icon">${icon('lock')}</span>
            <div>
              <p class="eyebrow">Turno actual</p>
              <h2>Caja cerrada</h2>
              <p class="cash-hero-sub">Abre la caja con la base inicial para empezar a cobrar.</p>
            </div>
          </div>
          <div class="cash-expected">
            <span>Efectivo esperado</span>
            <strong>$0</strong>
          </div>
        </div>
        <div class="cash-actions">
          <button class="btn btn--primary" type="button" data-action="open-cash">${icon('cash', 'icon icon--sm')} Abrir caja</button>
        </div>
        <section class="panel">
          <header class="panel-head"><h2>Historial de cajas</h2><span class="badge">${sessions.length}</span></header>
          ${sessionHistoryHTML(sessions, null)}
        </section>`;
      return;
    }

    const otherPayments = summary.byMethod.tarjeta + summary.byMethod.transferencia;
    const netMovements = summary.cashIn - summary.cashOut;

    container.innerHTML = `
      <div class="cash-hero">
        <div class="cash-hero-main">
          <span class="cash-icon">${icon('cash')}</span>
          <div>
            <p class="eyebrow">Turno actual</p>
            <h2>Caja abierta</h2>
            <p class="cash-hero-sub">Desde ${esc(fmtDateTime(summary.session.openedAt))} · ${num(summary.tickets)} venta(s) · ${summary.session.note ? esc(summary.session.note) : 'Sin nota de apertura'}</p>
          </div>
        </div>
        <div class="cash-expected">
          <span>Efectivo esperado</span>
          <strong>${esc(money(summary.expected))}</strong>
        </div>
      </div>

      <div class="cash-actions">
        <button class="btn btn--primary" type="button" data-action="cash-in">${icon('plus', 'icon icon--sm')} Ingreso</button>
        <button class="btn btn--ghost" type="button" data-action="cash-out">${icon('minus', 'icon icon--sm')} Retiro</button>
        <div class="toolbar-spacer"></div>
        <button class="btn btn--danger-ghost" type="button" data-action="close-cash">${icon('lock', 'icon icon--sm')} Cerrar caja</button>
      </div>

      <div class="cash-kpis">
        <div class="cash-kpi"><span>Base inicial</span><strong>${esc(money(summary.session.openingAmount))}</strong></div>
        <div class="cash-kpi"><span>Ventas en efectivo</span><strong>${esc(money(summary.byMethod.efectivo))}</strong></div>
        <div class="cash-kpi"><span>Tarjeta y transferencia</span><strong>${esc(money(otherPayments))}</strong></div>
        <div class="cash-kpi"><span>Ingresos − retiros</span><strong>${esc(money(netMovements))}</strong></div>
      </div>

      <div class="cash-grid">
        <section class="panel">
          <header class="panel-head"><h2>Movimientos del turno</h2><span class="badge">${summary.invoices.length + summary.movements.length}</span></header>
          ${cashLedgerHTML(summary)}
        </section>
        <section class="panel">
          <header class="panel-head"><h2>Historial de cajas</h2><span class="badge">${sessions.length}</span></header>
          ${sessionHistoryHTML(sessions, summary)}
        </section>
      </div>`;
  }

  function openCashOpenModal() {
    if (state.session) {
      toast('La caja ya está abierta.', 'info');
      return;
    }
    const amount = $('#opening-amount');
    const note = $('#opening-note');
    if (amount) amount.value = '0';
    if (note) note.value = '';
    openModal('modal-cash-open', '#opening-amount');
  }

  async function confirmOpenCash() {
    const amount = parseAmount($('#opening-amount') ? $('#opening-amount').value : 0);
    const note = $('#opening-note') ? $('#opening-note').value : '';
    const button = $('#confirm-open-cash');
    if (button) button.disabled = true;
    try {
      await DB.openSession(amount, note);
      closeModal('modal-cash-open', true);
      await updateSessionChrome();
      await renderCash();
      toast('Caja abierta. Ya puedes cobrar.', 'success');
    } catch (error) {
      toast(error.message || 'No se pudo abrir la caja.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function openCloseCashModal() {
    const summary = await DB.getSessionSummary();
    if (!summary) {
      toast('No hay una caja abierta.', 'warning');
      return;
    }
    UI.closeExpected = summary.expected;
    const summaryEl = $('#close-summary');
    if (summaryEl) {
      summaryEl.innerHTML = `
        <div><span>Base inicial</span><strong>${esc(money(summary.session.openingAmount))}</strong></div>
        <div><span>Ventas efectivo</span><strong>${esc(money(summary.byMethod.efectivo))}</strong></div>
        <div><span>Ingresos</span><strong>${esc(money(summary.cashIn))}</strong></div>
        <div><span>Retiros</span><strong>−${esc(money(summary.cashOut))}</strong></div>
        <div class="close-expected"><span>Esperado en caja</span><strong>${esc(money(summary.expected))}</strong></div>`;
    }
    const counted = $('#closing-amount');
    if (counted) counted.value = String(summary.expected);
    const note = $('#closing-note');
    if (note) note.value = '';
    updateCloseDifference();
    openModal('modal-cash-close', '#closing-amount');
  }

  function updateCloseDifference() {
    const input = $('#closing-amount');
    const el = $('#close-difference');
    if (!input || !el) return;
    const counted = parseAmount(input.value);
    const difference = counted - UI.closeExpected;
    el.textContent = difference === 0
      ? 'Diferencia: $0 · cuadra'
      : `Diferencia: ${difference > 0 ? '+' : '−'}${money(Math.abs(difference))}`;
    el.classList.toggle('is-bad', difference !== 0);
  }

  async function confirmCloseCash() {
    const counted = parseAmount($('#closing-amount') ? $('#closing-amount').value : 0);
    const note = $('#closing-note') ? $('#closing-note').value : '';
    const button = $('#confirm-close-cash');
    if (button) button.disabled = true;
    try {
      const result = await DB.closeSession(counted, note);
      closeModal('modal-cash-close', true);
      await updateSessionChrome();
      await renderCash();
      const difference = result.difference || 0;
      if (difference === 0) {
        toast('Caja cerrada. El efectivo cuadra perfecto.', 'success');
      } else if (difference > 0) {
        toast(`Caja cerrada. Sobran ${money(difference)} en efectivo.`, 'warning');
      } else {
        toast(`Caja cerrada. Faltan ${money(-difference)} en efectivo.`, 'error');
      }
    } catch (error) {
      toast(error.message || 'No se pudo cerrar la caja.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  function openCashMoveModal(type) {
    const hidden = $('#cash-move-type');
    const title = $('#modal-cash-move-title');
    const amount = $('#cash-move-amount');
    const note = $('#cash-move-note');
    if (hidden) hidden.value = type;
    if (title) title.textContent = type === 'out' ? 'Registrar retiro' : 'Registrar ingreso';
    if (amount) amount.value = '0';
    if (note) note.value = '';
    openModal('modal-cash-move', '#cash-move-amount');
  }

  async function saveCashMove() {
    const type = $('#cash-move-type') ? $('#cash-move-type').value : 'in';
    const amount = parseAmount($('#cash-move-amount') ? $('#cash-move-amount').value : 0);
    const note = $('#cash-move-note') ? $('#cash-move-note').value : '';
    const button = $('#save-cash-move');
    if (button) button.disabled = true;
    try {
      await DB.addCashMovement(type, amount, note);
      closeModal('modal-cash-move', true);
      await updateSessionChrome();
      await renderCash();
      toast(type === 'out' ? 'Retiro registrado.' : 'Ingreso registrado.', 'success');
    } catch (error) {
      toast(error.message || 'No se pudo guardar el movimiento.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  /* ------------------------------------------------------------------ *
   * Inventario
   * ------------------------------------------------------------------ */
  function syncCategoryFilters() {
    const categoryNames = state.categories.map((category) => category.name);

    const inventorySelect = $('#inv-category');
    if (inventorySelect) {
      const current = UI.invCategory;
      inventorySelect.innerHTML = '<option value="">Todas las categorías</option>'
        + categoryNames.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join('');
      inventorySelect.value = categoryNames.includes(current) ? current : '';
      UI.invCategory = inventorySelect.value;
    }

    const productSelect = $('#product-category');
    if (productSelect) {
      const current = productSelect.value;
      productSelect.innerHTML = '<option value="">Seleccionar categoría</option>'
        + categoryNames.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join('');
      if (categoryNames.includes(current)) productSelect.value = current;
    }
  }

  function marginOf(product) {
    const price = Number(product.price) || 0;
    const cost = Number(product.cost) || 0;
    if (!price) return 0;
    return Math.round(((price - cost) / price) * 100);
  }

  function renderInventory() {
    const tbody = $('#inventory-body');
    if (!tbody) return;
    const rows = DB.filterProducts({
      search: UI.invSearch,
      category: UI.invCategory,
      status: UI.invStatus
    });

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="9">${emptyState('box', 'Sin productos', 'Cambia los filtros o agrega un producto nuevo.')}</td></tr>`;
    } else {
      tbody.innerHTML = rows.map((product) => {
        const status = DB.stockStatus(product);
        const margin = marginOf(product);
        const statusLabel = status === 'out' ? 'Agotado' : status === 'low' ? 'Stock bajo' : 'Disponible';
        return `
          <tr>
            <td><span class="cell-code">${esc(product.code)}</span></td>
            <td>
              <div class="cell-product">
                <strong>${esc(product.name)}</strong>
                <small>${esc(product.description || 'Sin descripción')}</small>
              </div>
            </td>
            <td>${esc(product.category || '—')}</td>
            <td class="num">${esc(money(product.price))}</td>
            <td class="num">${esc(money(product.cost))}</td>
            <td class="num">${margin}%</td>
            <td>
              <span class="stock-pill ${status === 'out' ? 'is-out' : status === 'low' ? 'is-low' : ''}" title="${esc(statusLabel)}">${num(product.stock)}</span>
            </td>
            <td>${product.active === false ? '<span class="badge badge--muted">Inactivo</span>' : '<span class="badge badge--success">Activo</span>'}</td>
            <td>
              <div class="row-actions">
                <button class="row-btn" type="button" data-action="edit-product" data-id="${product.id}" title="Editar" aria-label="Editar ${esc(product.name)}">${icon('edit')}</button>
                <button class="row-btn" type="button" data-action="stock-product" data-id="${product.id}" title="Ajustar stock" aria-label="Ajustar stock de ${esc(product.name)}">${icon('box')}</button>
                <button class="row-btn" type="button" data-action="toggle-product" data-id="${product.id}" title="${product.active === false ? 'Activar' : 'Desactivar'}" aria-label="${product.active === false ? 'Activar' : 'Desactivar'} ${esc(product.name)}">${icon(product.active === false ? 'check' : 'lock')}</button>
                <button class="row-btn row-btn--danger" type="button" data-action="delete-product" data-id="${product.id}" title="Eliminar" aria-label="Eliminar ${esc(product.name)}">${icon('trash')}</button>
              </div>
            </td>
          </tr>`;
      }).join('');
    }

    const lowCount = state.products.filter((product) => product.active !== false && ['low', 'out'].includes(DB.stockStatus(product))).length;
    const foot = $('#inventory-foot');
    if (foot) {
      foot.innerHTML = `<span>${num(rows.length)} producto(s) · ${num(state.products.length)} en total</span><span>${lowCount ? `${num(lowCount)} con stock bajo` : 'Sin alertas de stock'}</span>`;
    }
    const subtitle = $('#view-subtitle');
    if (subtitle && UI.view === 'inventario') subtitle.textContent = `${num(state.products.length)} productos · ${lowCount} con stock bajo`;
  }

  function updateMarginPreview() {
    const priceInput = $('#product-price');
    const costInput = $('#product-cost');
    const preview = $('#product-margin');
    if (!priceInput || !costInput || !preview) return;
    const price = Number(priceInput.value) || 0;
    const cost = Number(costInput.value) || 0;
    if (!price) {
      preview.textContent = 'Margen: —';
      return;
    }
    const profit = price - cost;
    const margin = Math.round((profit / price) * 100);
    preview.textContent = `Ganancia ${money(profit)} · ${margin}% de margen`;
  }

  function openProductModal(productId = null) {
    syncCategoryFilters();
    const product = productId ? DB.getProduct(productId) : null;
    const title = $('#modal-product-title');
    if (title) title.textContent = product ? 'Editar producto' : 'Nuevo producto';
    const setValue = (selector, value) => {
      const el = $(selector);
      if (el) el.value = value;
    };
    setValue('#product-id', product ? product.id : '');
    setValue('#product-code', product ? product.code : '');
    setValue('#product-name', product ? product.name : '');
    setValue('#product-category', product ? product.category : '');
    setValue('#product-price', product ? product.price : '');
    setValue('#product-cost', product ? product.cost : '');
    setValue('#product-stock', product ? product.stock : 0);
    setValue('#product-min-stock', product && product.minStock !== null && product.minStock !== undefined ? product.minStock : '');
    setValue('#product-description', product ? product.description : '');
    const active = $('#product-active');
    if (active) active.checked = product ? product.active !== false : true;
    const stockField = $('#product-stock-field');
    if (stockField) stockField.hidden = Boolean(product);
    const hint = $('#product-stock-hint');
    if (hint) {
      hint.textContent = product
        ? 'El stock se cambia desde "Ajustar stock" para dejar trazabilidad.'
        : 'El stock inicial genera un movimiento de inventario.';
    }
    updateMarginPreview();
    openModal('modal-product', '#product-code');
  }

  async function saveProductFromModal() {
    const idValue = $('#product-id') ? $('#product-id').value : '';
    const data = {
      code: $('#product-code') ? $('#product-code').value : '',
      name: $('#product-name') ? $('#product-name').value : '',
      category: $('#product-category') ? $('#product-category').value : '',
      price: $('#product-price') ? $('#product-price').value : 0,
      cost: $('#product-cost') ? $('#product-cost').value : 0,
      stock: $('#product-stock') ? $('#product-stock').value : 0,
      minStock: $('#product-min-stock') ? $('#product-min-stock').value : '',
      description: $('#product-description') ? $('#product-description').value : '',
      active: $('#product-active') ? $('#product-active').checked : true
    };
    const button = $('#save-product-btn');
    if (button) button.disabled = true;
    try {
      await DB.saveProduct(data, idValue ? Number(idValue) : null);
      await DB.refresh();
      closeModal('modal-product', true);
      await updateSessionChrome();
      syncCategoryFilters();
      renderInventory();
      renderPos();
      toast(idValue ? 'Producto actualizado.' : 'Producto agregado.', 'success');
    } catch (error) {
      toast(error.message || 'No se pudo guardar el producto.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  function openStockModal(productId) {
    const product = DB.getProduct(productId);
    if (!product) {
      toast('El producto ya no existe.', 'error');
      return;
    }
    UI.stockCurrent = Number(product.stock) || 0;
    const id = $('#stock-product-id');
    const name = $('#stock-product-name');
    const current = $('#stock-current');
    if (id) id.value = product.id;
    if (name) name.textContent = product.name;
    if (current) current.textContent = num(product.stock);
    const mode = $('#stock-mode');
    const qty = $('#stock-qty');
    const reason = $('#stock-reason');
    if (mode) mode.value = 'in';
    if (qty) qty.value = '0';
    if (reason) reason.value = '';
    updateStockPreview();
    openModal('modal-stock', '#stock-qty');
  }

  function updateStockPreview() {
    const mode = $('#stock-mode') ? $('#stock-mode').value : 'in';
    const qty = round($('#stock-qty') ? $('#stock-qty').value : 0);
    const preview = $('#stock-preview');
    if (!preview) return;
    const result = mode === 'in' ? UI.stockCurrent + qty : mode === 'out' ? UI.stockCurrent - qty : qty;
    preview.textContent = `Stock resultante: ${num(result)}${result < 0 ? ' · no puede quedar negativo' : ''}`;
    preview.style.color = result < 0 ? 'var(--danger)' : '';
  }

  async function saveStockAdjustment() {
    const productId = $('#stock-product-id') ? Number($('#stock-product-id').value) : null;
    const mode = $('#stock-mode') ? $('#stock-mode').value : 'in';
    const quantity = round($('#stock-qty') ? $('#stock-qty').value : 0);
    const reason = $('#stock-reason') ? $('#stock-reason').value : '';
    const button = $('#save-stock-btn');
    if (button) button.disabled = true;
    try {
      await DB.adjustStock(productId, { mode, quantity, reason });
      await DB.refresh();
      closeModal('modal-stock', true);
      await updateSessionChrome();
      renderInventory();
      renderPos();
      toast('Stock actualizado.', 'success');
    } catch (error) {
      toast(error.message || 'No se pudo ajustar el stock.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  function openCategoryModal() {
    const input = $('#category-name');
    if (input) input.value = '';
    openModal('modal-category', '#category-name');
  }

  async function saveCategory() {
    const input = $('#category-name');
    const name = input ? input.value : '';
    const button = $('#save-category-btn');
    if (button) button.disabled = true;
    try {
      await DB.addCategory(name);
      await DB.refresh();
      syncCategoryFilters();
      closeModal('modal-category', true);
      toast('Categoría creada.', 'success');
    } catch (error) {
      toast(error.message || 'No se pudo crear la categoría.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  /* ------------------------------------------------------------------ *
   * Ventas
   * ------------------------------------------------------------------ */
  function getSalesRange() {
    if (UI.salesRange === 'today') return DB.dayRange();
    if (UI.salesRange === '7') return DB.rangeFromDays(7);
    if (UI.salesRange === '30') return DB.rangeFromDays(30);
    return { from: null, to: null };
  }

  async function renderSales() {
    const range = getSalesRange();
    const result = await DB.listInvoices({
      from: range.from,
      to: range.to,
      search: UI.salesSearch,
      payment: UI.salesPayment,
      status: UI.salesStatus,
      page: UI.salesPage,
      pageSize: 15
    });
    UI.salesPage = result.page;
    UI.salesPages = result.pages;

    const tbody = $('#sales-body');
    if (!tbody) return;
    if (!result.rows.length) {
      tbody.innerHTML = `<tr><td colspan="7">${emptyState('receipt', 'Sin ventas', 'No hay tickets que coincidan con los filtros.')}</td></tr>`;
    } else {
      tbody.innerHTML = result.rows.map((invoice) => `
        <tr>
          <td><strong>#${invoice.number}</strong></td>
          <td><span class="cell-muted">${esc(fmtDateTime(invoice.date))}</span></td>
          <td><span class="badge">${esc(methodLabel(invoice.paymentMethod))}</span></td>
          <td class="num">${num(invoice.itemsCount)}</td>
          <td class="num money">${esc(money(invoice.total))}</td>
          <td>${statusBadge(invoice.status)}</td>
          <td>
            <div class="row-actions">
              <button class="row-btn" type="button" data-action="view-invoice" data-id="${invoice.id}" title="Ver ticket" aria-label="Ver venta ${invoice.number}">${icon('eye')}</button>
              <button class="row-btn" type="button" data-action="print-invoice" data-id="${invoice.id}" title="Imprimir" aria-label="Imprimir venta ${invoice.number}">${icon('print')}</button>
              ${invoice.status === 'completed' ? `<button class="row-btn row-btn--danger" type="button" data-action="void-invoice" data-id="${invoice.id}" title="Anular" aria-label="Anular venta ${invoice.number}">${icon('x')}</button>` : ''}
            </div>
          </td>
        </tr>`).join('');
    }

    const count = $('#sales-count');
    if (count) count.textContent = `${num(result.total)} venta(s)`;
    const pageInfo = $('#sales-page-info');
    if (pageInfo) pageInfo.textContent = `Página ${result.page} de ${result.pages}`;
    const prev = $('#sales-prev');
    const next = $('#sales-next');
    if (prev) prev.disabled = result.page <= 1;
    if (next) next.disabled = result.page >= result.pages;
    const subtitle = $('#view-subtitle');
    if (subtitle && UI.view === 'ventas') subtitle.textContent = `${num(result.total)} venta(s) en el periodo`;
  }

  async function openInvoiceModal(invoiceId) {
    const data = await DB.getInvoice(invoiceId);
    if (!data) {
      toast('La venta ya no existe.', 'error');
      return;
    }
    UI.currentInvoiceId = data.invoice.id;
    const content = $('#invoice-content');
    if (content) content.innerHTML = receiptHTML(data.invoice, data.details);
    const title = $('#modal-invoice-title');
    if (title) title.textContent = `Venta #${data.invoice.number}`;
    const voidButton = $('#void-invoice-btn');
    if (voidButton) voidButton.hidden = data.invoice.status !== 'completed';
    openModal('modal-invoice', '#print-invoice-btn');
  }

  function openVoidModal(invoiceId) {
    UI.voidInvoiceId = Number(invoiceId);
    const numberEl = $('#void-invoice-number');
    if (numberEl) numberEl.textContent = '';
    const reason = $('#void-reason');
    if (reason) reason.value = '';
    openModal('modal-void', '#void-reason');
    DB.getInvoice(invoiceId).then((data) => {
      if (data && numberEl) numberEl.textContent = `#${data.invoice.number}`;
    }).catch(() => {});
  }

  async function confirmVoidInvoice() {
    if (!UI.voidInvoiceId) return;
    const reason = $('#void-reason') ? $('#void-reason').value : '';
    const button = $('#confirm-void-btn');
    if (button) button.disabled = true;
    try {
      await DB.voidInvoice(UI.voidInvoiceId, reason);
      await DB.refresh();
      closeModal('modal-void', true);
      closeModal('modal-invoice', true);
      await updateSessionChrome();
      await renderView(UI.view);
      toast('Venta anulada. El stock volvió al inventario.', 'success');
    } catch (error) {
      toast(error.message || 'No se pudo anular la venta.', 'error');
    } finally {
      if (button) button.disabled = false;
      UI.voidInvoiceId = null;
    }
  }

  /* ------------------------------------------------------------------ *
   * Reportes
   * ------------------------------------------------------------------ */
  function destroyChart(name) {
    if (UI.charts[name]) {
      try {
        UI.charts[name].destroy();
      } catch (error) {
        /* ignorar */
      }
      delete UI.charts[name];
    }
  }

  function renderDailyChart(report) {
    if (typeof Chart === 'undefined') return;
    const canvas = $('#chart-daily');
    if (!canvas) return;
    destroyChart('daily');
    UI.charts.daily = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: report.days.map((day) => day.label.toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric' })),
        datasets: [{
          label: 'Ventas',
          data: report.days.map((day) => day.total),
          backgroundColor: '#b52f50',
          hoverBackgroundColor: '#98233f',
          borderRadius: 7,
          maxBarThickness: 38
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (context) => ` ${money(context.raw)}`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { color: '#6e7a72' }
          },
          y: {
            beginAtZero: true,
            grid: { color: '#e2d8c6' },
            border: { display: false },
            ticks: {
              color: '#6e7a72',
              callback: (value) => money(value)
            }
          }
        }
      }
    });
  }

  function renderPaymentChart(report) {
    if (typeof Chart === 'undefined') return;
    const canvas = $('#chart-payments');
    if (!canvas) return;
    destroyChart('payments');
    UI.charts.payments = new Chart(canvas.getContext('2d'), {
      type: 'doughnut',
      data: {
        labels: ['Efectivo', 'Tarjeta', 'Transferencia'],
        datasets: [{
          data: [report.payments.efectivo, report.payments.tarjeta, report.payments.transferencia],
          backgroundColor: ['#0e6557', '#b52f50', '#d9912f'],
          borderColor: '#fffdf9',
          borderWidth: 3,
          hoverOffset: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: '#4e5d55',
              usePointStyle: true,
              pointStyle: 'rectRounded',
              boxWidth: 9,
              boxHeight: 9,
              padding: 14
            }
          },
          tooltip: {
            callbacks: {
              label: (context) => ` ${context.label}: ${money(context.raw)}`
            }
          }
        }
      }
    });
  }

  function renderTopProducts(report) {
    const container = $('#top-products');
    if (!container) return;
    if (!report.topProducts.length) {
      container.innerHTML = emptyState('chart', 'Sin ventas en el periodo', 'Prueba con un rango de fechas más amplio.');
      return;
    }
    container.innerHTML = report.topProducts.map((product, index) => `
      <div class="rank-row">
        <span class="rank-pos">${index + 1}</span>
        <div class="rank-main">
          <strong>${esc(product.name)}</strong>
          <span>${num(product.quantity)} unidad(es) · ${esc(product.code)}</span>
        </div>
        <span class="rank-value">${esc(money(product.revenue))}</span>
      </div>`).join('');
  }

  function renderCategoryReport(report) {
    const container = $('#category-report');
    if (!container) return;
    if (!report.categories.length) {
      container.innerHTML = emptyState('tag', 'Sin categorías vendidas', 'Las ventas del periodo se agruparán aquí.');
      return;
    }
    const max = Math.max(...report.categories.map((category) => category.total), 1);
    container.innerHTML = report.categories.map((category) => {
      const percent = Math.max(2, Math.round((category.total / max) * 100));
      return `
        <div class="bar-row">
          <div class="bar-top"><strong>${esc(category.name)}</strong><span>${esc(money(category.total))}</span></div>
          <div class="bar-track"><div class="bar-fill" style="width:${percent}%"></div></div>
        </div>`;
    }).join('');
  }

  async function renderReports() {
    const report = await DB.getReports(UI.reportDays);
    UI.lastReport = report;
    const set = (selector, value) => {
      const el = $(selector);
      if (el) el.textContent = value;
    };
    set('#rep-sales', money(report.sales));
    set('#rep-tickets', `${num(report.tickets)} ticket(s)`);
    set('#rep-average', money(report.average));
    set('#rep-profit', money(report.profit));
    set('#rep-margin', `${report.sales ? Math.round((report.profit / report.sales) * 100) : 0}% de margen`);
    set('#rep-tax', money(report.tax));
    set('#rep-discount', `${money(report.discount)} en descuentos`);
    const subtitle = $('#view-subtitle');
    if (subtitle && UI.view === 'reportes') {
      subtitle.textContent = UI.reportDays === 1 ? 'Hoy' : `Últimos ${UI.reportDays} días`;
    }
    renderDailyChart(report);
    renderPaymentChart(report);
    renderTopProducts(report);
    renderCategoryReport(report);
  }

  /* ------------------------------------------------------------------ *
   * Ajustes
   * ------------------------------------------------------------------ */
  function renderSettings() {
    const company = state.company;
    const settings = state.settings;
    const setValue = (selector, value) => {
      const el = $(selector);
      if (el) el.value = value;
    };
    setValue('#company-name', company.name || '');
    setValue('#company-address', company.address || '');
    setValue('#company-phone', company.phone || '');
    setValue('#company-email', company.email || '');
    setValue('#company-tax-id', company.taxId || '');
    setValue('#tax-rate', settings.iva || 0);
    setValue('#stock-minimum', settings.stockMin || 0);
    setValue('#ticket-footer', settings.ticketFooter || '');
    const included = $('#iva-included');
    if (included) included.checked = Boolean(settings.ivaIncluded);
    const lastBackup = $('#last-backup');
    if (lastBackup) {
      lastBackup.textContent = settings.lastBackup
        ? new Date(settings.lastBackup).toLocaleString('es-CO')
        : 'Nunca';
    }
  }

  async function saveCompanySettings() {
    const button = $('#save-company-btn');
    if (button) button.disabled = true;
    try {
      await DB.saveCompany({
        name: $('#company-name') ? $('#company-name').value : '',
        address: $('#company-address') ? $('#company-address').value : '',
        phone: $('#company-phone') ? $('#company-phone').value : '',
        email: $('#company-email') ? $('#company-email').value : '',
        taxId: $('#company-tax-id') ? $('#company-tax-id').value : ''
      });
      toast('Datos de la empresa guardados.', 'success');
    } catch (error) {
      toast(error.message || 'No se pudieron guardar los datos.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function saveTaxSettings() {
    const button = $('#save-settings-btn');
    if (button) button.disabled = true;
    try {
      await DB.saveSettings({
        iva: $('#tax-rate') ? $('#tax-rate').value : 0,
        stockMin: $('#stock-minimum') ? $('#stock-minimum').value : 0,
        ivaIncluded: $('#iva-included') ? $('#iva-included').checked : false,
        ticketFooter: $('#ticket-footer') ? $('#ticket-footer').value : ''
      });
      renderTicket();
      toast('Configuración guardada.', 'success');
    } catch (error) {
      toast(error.message || 'No se pudo guardar la configuración.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function exportBackup() {
    const button = $('#export-data-btn');
    if (button) button.disabled = true;
    try {
      const data = await DB.exportBackup();
      const saved = await saveTextFile(
        `heladeria-respaldo-${dateStamp()}.json`,
        JSON.stringify(data, null, 2),
        'application/json',
        'json'
      );
      if (!saved) {
        toast('Exportación cancelada.', 'info');
        return;
      }
      await DB.markBackup();
      renderSettings();
      toast('Respaldo guardado. Consérvalo fuera del equipo.', 'success');
    } catch (error) {
      toast(error.message || 'No se pudo exportar el respaldo.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function importBackupFile(file) {
    if (!file) return;
    const text = await file.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (error) {
      toast('El archivo no contiene JSON válido.', 'error');
      return;
    }
    if (!data || !Array.isArray(data.products) || !Array.isArray(data.invoices)) {
      toast('El archivo no parece un respaldo de este sistema.', 'error');
      return;
    }
    const ok = await confirmDialog({
      title: '¿Importar respaldo?',
      message: `Se reemplazarán todos los datos actuales por ${data.products.length} producto(s) y ${data.invoices.length} venta(s). Esta acción no se puede deshacer.`,
      okText: 'Importar y reemplazar',
      eyebrow: 'Respaldo'
    });
    if (!ok) return;
    try {
      await DB.importBackup(data);
      UI.cart = [];
      UI.discount = 0;
      UI.cash = 0;
      UI.commanded = {};
      UI.lastCommand = null;
      await DB.refresh();
      await updateSessionChrome();
      await refreshCommandBadge();
      renderSettings();
      renderPos();
      toast('Respaldo importado correctamente.', 'success');
    } catch (error) {
      toast(error.message || 'No se pudo importar el respaldo.', 'error');
    }
  }

  async function resetEverything() {
    const ok = await confirmDialog({
      title: '¿Borrar todos los datos?',
      message: 'Se eliminarán productos, ventas, caja y configuración. Se cargarán los productos de ejemplo iniciales. Exporta un respaldo antes si los necesitas.',
      okText: 'Sí, borrar todo',
      eyebrow: 'Zona peligrosa'
    });
    if (!ok) return;
    const button = $('#reset-data-btn');
    if (button) button.disabled = true;
    try {
      await DB.resetAll();
      UI.cart = [];
      UI.discount = 0;
      UI.cash = 0;
      UI.commanded = {};
      UI.lastCommand = null;
      await updateSessionChrome();
      await refreshCommandBadge();
      renderSettings();
      renderPos();
      toast('Datos restablecidos.', 'success');
    } catch (error) {
      toast(error.message || 'No se pudieron borrar los datos.', 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  /* ------------------------------------------------------------------ *
   * Recibos e impresión
   * ------------------------------------------------------------------ */
  function receiptHTML(invoice, details) {
    if (window.Printer) return window.Printer.ticketHTML(invoice, details);
    return '<p class="muted">La capa de impresión no está disponible.</p>';
  }

  async function printInvoiceById(invoiceId) {
    const data = await DB.getInvoice(invoiceId);
    if (!data) {
      toast('No se encontró la venta para imprimir.', 'error');
      return;
    }
    if (!window.Printer) {
      toast('La capa de impresión no está disponible.', 'error');
      return;
    }
    try {
      toast('Abriendo el diálogo de impresión…', 'info');
      await window.Printer.printTicket(data.invoice, data.details);
    } catch (error) {
      console.error(error);
      toast('No se pudo abrir la impresión del ticket.', 'error');
    }
  }

  /* ------------------------------------------------------------------ *
   * Exportaciones CSV
   * ------------------------------------------------------------------ */
  function dateStamp() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function csvCell(value) {
    const text = String(value === null || value === undefined ? '' : value);
    return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  async function saveTextFile(filename, content, mime, kind) {
    if (window.desktop && typeof window.desktop.saveFile === 'function') {
      const result = await window.desktop.saveFile({ filename, content, kind });
      if (result && result.error) throw new Error(`No se pudo guardar: ${result.error}`);
      return Boolean(result && result.saved);
    }
    const blob = new Blob([content], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  }

  async function exportSalesCSV({ from, to, payment = '', status = '', search = '', filename }) {
    const result = await DB.listInvoices({
      from,
      to,
      payment,
      status,
      search,
      page: 1,
      pageSize: 100000
    });
    if (!result.rows.length) {
      toast('No hay ventas para exportar.', 'warning');
      return;
    }
    const header = ['Venta', 'Fecha', 'Estado', 'Metodo', 'Items', 'Subtotal', 'Descuento', 'IVA', 'Total', 'Pagado', 'Cambio', 'Costo', 'Ganancia'];
    const lines = result.rows.map((invoice) => [
      invoice.number,
      new Date(invoice.date).toLocaleString('es-CO'),
      invoice.status === 'voided' ? 'Anulada' : 'Completada',
      methodLabel(invoice.paymentMethod),
      invoice.itemsCount,
      invoice.subtotal,
      invoice.discount || 0,
      invoice.tax,
      invoice.total,
      invoice.paid,
      invoice.change,
      invoice.costTotal || 0,
      invoice.profit || 0
    ].map(csvCell).join(';'));
    const saved = await saveTextFile(
      filename || `ventas-${dateStamp()}.csv`,
      `\uFEFF${header.join(';')}\r\n${lines.join('\r\n')}`,
      'text/csv;charset=utf-8',
      'csv'
    );
    toast(saved ? 'CSV guardado.' : 'Exportación cancelada.', saved ? 'success' : 'info');
  }

  /* ------------------------------------------------------------------ *
   * Atajos y eventos
   * ------------------------------------------------------------------ */
  function isTypingTarget(target) {
    return target && target.matches && target.matches('input, textarea, select');
  }

  function bindEvents() {
    /* Navegación */
    document.addEventListener('click', guard(async (event) => {
      const go = event.target.closest('[data-go]');
      if (go) {
        event.preventDefault();
        await navigate(go.dataset.go);
        return;
      }
      const viewInvoice = event.target.closest('[data-view-invoice]');
      if (viewInvoice) {
        await openInvoiceModal(Number(viewInvoice.dataset.viewInvoice));
        return;
      }
      const stockButton = event.target.closest('[data-stock]');
      if (stockButton) {
        openStockModal(Number(stockButton.dataset.stock));
        return;
      }
      const close = event.target.closest('[data-close]');
      if (close) {
        const modal = close.closest('.modal');
        if (modal) closeModal(modal.id);
      }
    }));

    $$('.nav-item').forEach((link) => {
      link.addEventListener('click', guard(async (event) => {
        event.preventDefault();
        await navigate(link.dataset.view);
      }));
    });

    const menuButton = $('#menu-btn');
    if (menuButton) menuButton.addEventListener('click', toggleSidebar);
    const scrim = $('#sidebar-scrim');
    if (scrim) scrim.addEventListener('click', closeSidebar);
    const helpButton = $('#help-btn');
    if (helpButton) helpButton.addEventListener('click', () => openModal('modal-shortcuts', '.btn--primary'));
    const shortcutsButton = $('#shortcuts-btn');
    if (shortcutsButton) shortcutsButton.addEventListener('click', () => openModal('modal-shortcuts', '.btn--primary'));

    /* Confiar en que los botones de cerrar/confirmar */
    const confirmOk = $('#confirm-ok');
    if (confirmOk) confirmOk.addEventListener('click', () => resolveConfirm(true));
    const confirmCancel = $('#confirm-cancel');
    if (confirmCancel) confirmCancel.addEventListener('click', () => resolveConfirm(false));

    /* Vender: búsqueda y categorías */
    const posSearch = $('#pos-search');
    if (posSearch) {
      posSearch.addEventListener('input', debounce(() => {
        UI.posSearch = posSearch.value;
        renderPosGrid();
      }, 90));
      posSearch.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          addFirstSearchMatch();
        }
      });
    }

    const posCategories = $('#pos-categories');
    if (posCategories) {
      posCategories.addEventListener('click', (event) => {
        const chip = event.target.closest('[data-category]');
        if (!chip) return;
        UI.posCategory = chip.dataset.category;
        renderPosCategories();
        renderPosGrid();
      });
    }

    const posGrid = $('#pos-grid');
    if (posGrid) {
      posGrid.addEventListener('click', (event) => {
        const tile = event.target.closest('[data-add]');
        if (!tile) return;
        addToCart(Number(tile.dataset.add), tile);
      });
    }

    /* Ticket */
    const clearTicket = $('#clear-ticket');
    if (clearTicket) clearTicket.addEventListener('click', guard(() => startNewSale()));

    const ticketLines = $('#ticket-lines');
    if (ticketLines) {
      ticketLines.addEventListener('click', (event) => {
        const button = event.target.closest('[data-ticket-action]');
        if (!button) return;
        const productId = Number(button.dataset.product);
        if (button.dataset.ticketAction === 'inc') changeCartQuantity(productId, 1);
        if (button.dataset.ticketAction === 'dec') changeCartQuantity(productId, -1);
        if (button.dataset.ticketAction === 'remove') removeCartLine(productId);
      });
    }

    const paymentMethods = $('#payment-methods');
    if (paymentMethods) {
      paymentMethods.addEventListener('click', (event) => {
        const button = event.target.closest('[data-method]');
        if (!button) return;
        UI.method = button.dataset.method;
        renderPaymentState();
      });
    }

    const cashReceived = $('#cash-received');
    if (cashReceived) {
      cashReceived.addEventListener('input', () => {
        cashReceived.value = cashReceived.value.replace(/[^\d]/g, '');
        UI.cash = parseAmount(cashReceived.value);
        updateChange();
      });
    }

    const exactCash = $('#exact-cash');
    if (exactCash) {
      exactCash.addEventListener('click', () => {
        const total = currentTotals().total;
        UI.cash = total;
        if (cashReceived) cashReceived.value = String(total || '');
        updateChange();
      });
    }

    const cashChips = $('#cash-chips');
    if (cashChips) {
      cashChips.addEventListener('click', (event) => {
        const chip = event.target.closest('[data-cash]');
        if (!chip) return;
        UI.cash = Number(chip.dataset.cash) || 0;
        if (cashReceived) cashReceived.value = String(UI.cash);
        updateChange();
      });
    }

    const chargeButton = $('#charge-btn');
    if (chargeButton) chargeButton.addEventListener('click', guard(() => chargeSale()));

    const discountButton = $('#discount-btn');
    if (discountButton) {
      discountButton.addEventListener('click', () => {
        const input = $('#discount-amount');
        if (input) input.value = String(UI.discount || 0);
        const hint = $('#discount-hint');
        if (hint) hint.textContent = `Subtotal del ticket: ${money(currentSubtotal())}`;
        openModal('modal-discount', '#discount-amount');
      });
    }

    const removeDiscount = $('#remove-discount');
    if (removeDiscount) {
      removeDiscount.addEventListener('click', () => {
        UI.discount = 0;
        renderTicket();
      });
    }

    const discountQuick = $('#discount-quick');
    if (discountQuick) {
      discountQuick.addEventListener('click', (event) => {
        const button = event.target.closest('[data-percent]');
        if (!button) return;
        const percent = Number(button.dataset.percent) || 0;
        const value = Math.round(currentSubtotal() * (percent / 100));
        const input = $('#discount-amount');
        if (input) input.value = String(value);
      });
    }

    const saveDiscount = $('#save-discount-btn');
    if (saveDiscount) {
      saveDiscount.addEventListener('click', () => {
        const input = $('#discount-amount');
        const value = Math.max(0, Math.min(parseAmount(input ? input.value : 0), currentSubtotal()));
        UI.discount = value;
        closeModal('modal-discount', true);
        renderTicket();
        toast(value ? 'Descuento aplicado.' : 'Descuento quitado.', 'success');
      });
    }

    /* Venta completada */
    const newSaleButton = $('#new-sale-btn');
    if (newSaleButton) {
      newSaleButton.addEventListener('click', () => {
        closeModal('modal-sale-done', true);
        focusPosSearch();
      });
    }
    const printLast = $('#print-last-btn');
    if (printLast) {
      printLast.addEventListener('click', guard(async () => {
        if (UI.lastInvoice) await printInvoiceById(UI.lastInvoice.id);
      }));
    }

    /* Caja */
    const cashView = $('#cash-view');
    if (cashView) {
      cashView.addEventListener('click', guard(async (event) => {
        const button = event.target.closest('[data-action]');
        if (!button) return;
        const action = button.dataset.action;
        if (action === 'open-cash') openCashOpenModal();
        if (action === 'close-cash') await openCloseCashModal();
        if (action === 'cash-in') openCashMoveModal('in');
        if (action === 'cash-out') openCashMoveModal('out');
      }));
    }

    const ticketOpenCash = $('#ticket-open-cash');
    if (ticketOpenCash) ticketOpenCash.addEventListener('click', openCashOpenModal);
    const confirmOpen = $('#confirm-open-cash');
    if (confirmOpen) confirmOpen.addEventListener('click', guard(confirmOpenCash));
    const confirmClose = $('#confirm-close-cash');
    if (confirmClose) confirmClose.addEventListener('click', guard(confirmCloseCash));
    const closingAmount = $('#closing-amount');
    if (closingAmount) closingAmount.addEventListener('input', updateCloseDifference);
    const saveCashMoveButton = $('#save-cash-move');
    if (saveCashMoveButton) saveCashMoveButton.addEventListener('click', guard(saveCashMove));

    /* Inventario */
    const invSearch = $('#inv-search');
    if (invSearch) {
      invSearch.addEventListener('input', debounce(() => {
        UI.invSearch = invSearch.value;
        renderInventory();
      }, 100));
    }
    const invCategory = $('#inv-category');
    if (invCategory) {
      invCategory.addEventListener('change', () => {
        UI.invCategory = invCategory.value;
        renderInventory();
      });
    }
    const invStatus = $('#inv-status');
    if (invStatus) {
      invStatus.addEventListener('change', () => {
        UI.invStatus = invStatus.value;
        renderInventory();
      });
    }
    const addProduct = $('#add-product-btn');
    if (addProduct) addProduct.addEventListener('click', () => openProductModal());
    const addCategory = $('#add-category-btn');
    if (addCategory) addCategory.addEventListener('click', openCategoryModal);

    const saveProduct = $('#save-product-btn');
    if (saveProduct) saveProduct.addEventListener('click', guard(saveProductFromModal));
    const productForm = $('#product-form');
    if (productForm) {
      productForm.addEventListener('submit', (event) => {
        event.preventDefault();
        saveProductFromModal().catch((error) => toast(error.message || 'No se pudo guardar.', 'error'));
      });
    }
    $$('#product-price, #product-cost').forEach((input) => input.addEventListener('input', updateMarginPreview));

    const inventoryBody = $('#inventory-body');
    if (inventoryBody) {
      inventoryBody.addEventListener('click', guard(async (event) => {
        const button = event.target.closest('[data-action]');
        if (!button) return;
        const id = Number(button.dataset.id);
        const action = button.dataset.action;
        if (action === 'edit-product') openProductModal(id);
        if (action === 'stock-product') openStockModal(id);
        if (action === 'toggle-product') {
          await DB.toggleProductActive(id);
          await DB.refresh();
          renderInventory();
          renderPos();
          toast('Estado del producto actualizado.', 'success');
        }
        if (action === 'delete-product') {
          const product = DB.getProduct(id);
          const ok = await confirmDialog({
            title: `¿Eliminar ${product ? product.name : 'este producto'}?`,
            message: 'Solo se puede eliminar si nunca se ha vendido. Si tiene ventas, desactívalo para conservar el historial.',
            okText: 'Eliminar producto'
          });
          if (!ok) return;
          try {
            await DB.deleteProduct(id);
            await DB.refresh();
            renderInventory();
            renderPos();
            toast('Producto eliminado.', 'success');
          } catch (error) {
            toast(error.message || 'No se pudo eliminar el producto.', 'error');
          }
        }
      }));
    }

    const saveStock = $('#save-stock-btn');
    if (saveStock) saveStock.addEventListener('click', guard(saveStockAdjustment));
    $$('#stock-mode, #stock-qty').forEach((input) => input.addEventListener('input', updateStockPreview));
    const saveCategory = $('#save-category-btn');
    if (saveCategory) saveCategory.addEventListener('click', guard(saveCategory));

    /* Ventas */
    const salesRange = $('#sales-range');
    if (salesRange) salesRange.addEventListener('change', guard(async () => {
      UI.salesRange = salesRange.value;
      UI.salesPage = 1;
      await renderSales();
    }));
    const salesPayment = $('#sales-payment');
    if (salesPayment) salesPayment.addEventListener('change', guard(async () => {
      UI.salesPayment = salesPayment.value;
      UI.salesPage = 1;
      await renderSales();
    }));
    const salesStatus = $('#sales-status');
    if (salesStatus) salesStatus.addEventListener('change', guard(async () => {
      UI.salesStatus = salesStatus.value;
      UI.salesPage = 1;
      await renderSales();
    }));
    const salesSearch = $('#sales-search');
    if (salesSearch) {
      salesSearch.addEventListener('input', debounce(guard(async () => {
        UI.salesSearch = salesSearch.value;
        UI.salesPage = 1;
        await renderSales();
      }), 120));
    }
    const salesPrev = $('#sales-prev');
    if (salesPrev) salesPrev.addEventListener('click', guard(async () => {
      if (UI.salesPage > 1) {
        UI.salesPage -= 1;
        await renderSales();
      }
    }));
    const salesNext = $('#sales-next');
    if (salesNext) salesNext.addEventListener('click', guard(async () => {
      if (UI.salesPage < UI.salesPages) {
        UI.salesPage += 1;
        await renderSales();
      }
    }));

    const salesBody = $('#sales-body');
    if (salesBody) {
      salesBody.addEventListener('click', guard(async (event) => {
        const button = event.target.closest('[data-action]');
        if (!button) return;
        const id = Number(button.dataset.id);
        const action = button.dataset.action;
        if (action === 'view-invoice') await openInvoiceModal(id);
        if (action === 'print-invoice') await printInvoiceById(id);
        if (action === 'void-invoice') openVoidModal(id);
      }));
    }

    const exportSales = $('#export-sales-btn');
    if (exportSales) {
      exportSales.addEventListener('click', guard(async () => {
        const range = getSalesRange();
        await exportSalesCSV({
          from: range.from,
          to: range.to,
          payment: UI.salesPayment,
          status: UI.salesStatus,
          search: UI.salesSearch,
          filename: `ventas-${dateStamp()}.csv`
        });
      }));
    }

    const printInvoice = $('#print-invoice-btn');
    if (printInvoice) {
      printInvoice.addEventListener('click', guard(async () => {
        if (UI.currentInvoiceId) await printInvoiceById(UI.currentInvoiceId);
      }));
    }
    const voidInvoice = $('#void-invoice-btn');
    if (voidInvoice) {
      voidInvoice.addEventListener('click', () => {
        const id = UI.currentInvoiceId;
        closeModal('modal-invoice', true);
        if (id) openVoidModal(id);
      });
    }
    const confirmVoid = $('#confirm-void-btn');
    if (confirmVoid) confirmVoid.addEventListener('click', guard(confirmVoidInvoice));

    /* Reportes */
    const reportRange = $('#report-range');
    if (reportRange) {
      reportRange.addEventListener('click', guard(async (event) => {
        const button = event.target.closest('[data-days]');
        if (!button) return;
        UI.reportDays = Number(button.dataset.days) || 7;
        $$('.seg-btn', reportRange).forEach((seg) => seg.classList.toggle('is-active', seg === button));
        await renderReports();
      }));
    }
    const exportReport = $('#export-report-btn');
    if (exportReport) {
      exportReport.addEventListener('click', guard(async () => {
        const range = DB.rangeFromDays(UI.reportDays);
        await exportSalesCSV({
          from: range.from,
          to: range.to,
          filename: `reporte-${UI.reportDays}-dias-${dateStamp()}.csv`
        });
      }));
    }

    /* Ajustes */
    const saveCompany = $('#save-company-btn');
    if (saveCompany) saveCompany.addEventListener('click', guard(saveCompanySettings));
    const saveSettings = $('#save-settings-btn');
    if (saveSettings) saveSettings.addEventListener('click', guard(saveTaxSettings));
    const exportData = $('#export-data-btn');
    if (exportData) exportData.addEventListener('click', guard(exportBackup));
    const importData = $('#import-data-btn');
    if (importData) {
      importData.addEventListener('click', () => {
        const input = $('#import-file');
        if (input) input.click();
      });
    }
    const importFile = $('#import-file');
    if (importFile) {
      importFile.addEventListener('change', guard(async () => {
        const file = importFile.files && importFile.files[0];
        try {
          await importBackupFile(file);
        } finally {
          importFile.value = '';
        }
      }));
    }
    const resetData = $('#reset-data-btn');
    if (resetData) resetData.addEventListener('click', guard(resetEverything));

    /* Comandas */
    ['#send-command-btn', '#send-command-view-btn', '#send-command-side-btn'].forEach((selector) => {
      const button = $(selector);
      if (button) button.addEventListener('click', guard(() => sendCommand()));
    });

    const commandFilter = $('#command-filter');
    if (commandFilter) {
      commandFilter.addEventListener('click', (event) => {
        const button = event.target.closest('[data-order-filter]');
        if (!button) return;
        UI.commandFilter = button.dataset.orderFilter || 'active';
        renderComandas();
      });
    }

    const commandRefresh = $('#command-refresh-btn');
    if (commandRefresh) {
      commandRefresh.addEventListener('click', guard(async () => {
        await renderComandas();
        toast('Comandas actualizadas.', 'success');
      }));
    }

    const commandList = $('#command-list');
    if (commandList) {
      commandList.addEventListener('click', guard(async (event) => {
        const button = event.target.closest('[data-order-action]');
        if (!button) return;
        const id = Number(button.dataset.id);
        const action = button.dataset.orderAction;
        if (action === 'ready') await changeOrderStatus(id, 'ready');
        if (action === 'delivered') await changeOrderStatus(id, 'delivered');
        if (action === 'print') await printOrderById(id);
      }));
    }

    const printCommandButton = $('#print-command-btn');
    if (printCommandButton) {
      printCommandButton.addEventListener('click', guard(async () => {
        if (!UI.lastCommand) {
          toast('No hay una comanda seleccionada.', 'info');
          return;
        }
        if (!window.Printer) {
          toast('La capa de impresión no está disponible.', 'error');
          return;
        }
        toast('Abriendo el diálogo de impresión.', 'info');
        await window.Printer.printCommand(UI.lastCommand);
      }));
    }

    /* Impresión */
    const printerFields = $$(
      '#printer-name, #printer-type, #printer-paper, #printer-copies, '
      + '#printer-auto-ticket, #printer-auto-command, #printer-header, #printer-footer, #print-test-kind'
    );
    printerFields.forEach((field) => {
      field.addEventListener('input', renderPrinterPreview);
      field.addEventListener('change', renderPrinterPreview);
    });

    const printerRefresh = $('#printer-refresh-btn');
    if (printerRefresh) {
      printerRefresh.addEventListener('click', guard(async () => {
        await renderPrinterSettings();
        toast('Lista de impresoras actualizada.', 'success');
      }));
    }

    const savePrinterButton = $('#save-printer-btn');
    if (savePrinterButton) savePrinterButton.addEventListener('click', guard(savePrinterSettings));

    const printTestButton = $('#print-test-btn');
    if (printTestButton) printTestButton.addEventListener('click', guard(printPrinterTest));

    /* Teclado */
    document.addEventListener('keydown', guard(async (event) => {
      const openModalEl = $$('.modal').filter((modal) => !modal.hidden).pop();
      if (openModalEl) {
        if (event.key === 'Escape') {
          event.preventDefault();
          closeTopModal();
          return;
        }
        if (event.key === 'Tab') {
          trapFocus(event, openModalEl);
        }
        return;
      }

      if (event.key === 'F2') {
        event.preventDefault();
        await focusSearch();
        return;
      }
      if (event.key === 'F4') {
        event.preventDefault();
        await startNewSale();
        return;
      }
      if (event.key === 'F8') {
        event.preventDefault();
        if (UI.view !== 'vender') await navigate('vender');
        await sendCommand();
        return;
      }
      if (event.key === 'F9') {
        event.preventDefault();
        if (UI.view !== 'vender') await navigate('vender');
        if (UI.method !== 'efectivo') {
          UI.method = 'efectivo';
          renderPaymentState();
        }
        const cash = $('#cash-received');
        if (cash) {
          cash.focus();
          cash.select();
        }
        return;
      }
      if (event.key === 'F12') {
        event.preventDefault();
        if (UI.cart.length) await chargeSale();
        else await navigate('vender');
        return;
      }
      if (event.key === 'Escape') {
        const active = document.activeElement;
        if (!$('#app-shell').classList.contains('sidebar-open') && active && isTypingTarget(active)) {
          if (active.id === 'pos-search') {
            active.value = '';
            UI.posSearch = '';
            renderPosGrid();
            active.focus();
          } else if (active.tagName === 'SELECT') {
            active.blur();
          } else {
            active.value = '';
            active.blur();
          }
        } else {
          closeSidebar();
        }
        return;
      }
      if (event.key === '?' && !isTypingTarget(event.target)) {
        event.preventDefault();
        openModal('modal-shortcuts', '.btn--primary');
      }
    }));

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) tickClock();
    });
  }

  async function focusSearch() {
    if (UI.view === 'vender') {
      const input = $('#pos-search');
      if (input) input.focus();
      return;
    }
    if (UI.view === 'inventario') {
      const input = $('#inv-search');
      if (input) input.focus();
      return;
    }
    if (UI.view === 'ventas') {
      const input = $('#sales-search');
      if (input) input.focus();
      return;
    }
    await navigate('vender');
    const input = $('#pos-search');
    if (input) input.focus();
  }

  function tickClock() {
    const now = new Date();
    const time = $('#clock-time');
    const date = $('#clock-date');
    if (time) time.textContent = now.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
    if (date) date.textContent = now.toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  /* ------------------------------------------------------------------ *
   * Inicio
   * ------------------------------------------------------------------ */
  async function init() {
    if (typeof Chart !== 'undefined') {
      Chart.defaults.font.family = "'Archivo', 'Segoe UI', sans-serif";
      Chart.defaults.font.size = 11;
      Chart.defaults.color = '#6e7a72';
    }

    bindEvents();
    tickClock();
    setInterval(tickClock, 20000);

    try {
      await DB.init();
    } catch (error) {
      console.error(error);
      toast('No se pudo abrir la base de datos local.', 'error');
      return;
    }

    await updateSessionChrome();
    await refreshCommandBadge();

    const hashView = (location.hash || '').replace('#', '');
    const initialView = VIEW_META[hashView] ? hashView : 'vender';
    await navigate(initialView, { updateHash: false });

    const subtitle = $('#view-subtitle');
    if (subtitle && initialView === 'vender') {
      const today = new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
      subtitle.textContent = `${today.charAt(0).toUpperCase()}${today.slice(1)} · F2 busca · F8 comanda · F9 efectivo · F12 cobra`;
    }

    if (initialView === 'vender') {
      const search = $('#pos-search');
      if (search) search.focus({ preventScroll: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
