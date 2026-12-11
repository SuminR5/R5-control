import {
  DEFAULT_EXCHANGE_RATE,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PROCESS_STATUSES,
  PROCESS_TYPES,
  PURCHASE_METHODS,
  STORAGE_KEYS
} from './config.js';
import {
  addPayment,
  clearCloudConfig,
  deleteAbono,
  deleteInvestment,
  deleteInvoice,
  deleteOrder,
  deletePayment,
  deleteProcess,
  enterLocalMode,
  getCloudConfig,
  getCurrentUser,
  getDocsConfig,
  getStorageMode,
  hasLocalData,
  importBackupJSON,
  initDatabase,
  loadAllData,
  migrateLocalToCloud,
  saveAbono,
  saveDocsConfig,
  saveExchangeRate,
  saveInvestment,
  saveInvoice,
  saveOrder,
  saveProcess,
  signInWithSupabase,
  signOutSupabase,
  testAndConnectSupabase
} from './db.js';
import {
  attachVEMoneyMask,
  buildGoogleSearchUrl,
  buildMercadoLibreUrl,
  computeProcessCalculations,
  downloadProcessICS,
  formatBsNumber,
  formatDDMMYYYY,
  formatSpanishLongDate,
  generateGoogleDocForProcess,
  getDaysUntilDeadline,
  parseVEInput,
  parseVenalumPDF
} from './processes.js';
import {
  computeDashboardStats,
  computeOrderStats,
  escapeHTML,
  formatDateFull,
  formatDateShort,
  formatOriginalAmount,
  formatUSD,
  formatVES,
  getStatusInfo,
  round2,
  todayISO,
  toUSD
} from './utils.js';

const state = {
  tab: 'dashboard',
  exchangeRate: DEFAULT_EXCHANGE_RATE,
  orders: [],
  payments: [],
  investments: [],
  processes: [],
  invoices: [],
  abonos: [],
  orderFilter: 'todos',
  orderSearch: '',
  processFilter: 'pendientes',
  processSearch: '',
  invoiceSubTab: 'facturas',
  invoiceSearch: '',
  investmentSearch: '',
  activeOrderId: null,
  loading: true
};

// DOM references
const mainView = document.getElementById('main-view');
const headerRateValue = document.getElementById('header-rate-value');
const syncStatusLabel = document.getElementById('sync-status-label');
const ratePillBtn = document.getElementById('rate-pill-btn');
const modalBackdrop = document.getElementById('modal-backdrop');
const modalTitle = document.getElementById('modal-title');
const modalBody = document.getElementById('modal-body');
const modalCloseBtn = document.getElementById('modal-close-btn');
const toastEl = document.getElementById('toast');

// Auth DOM references
const authScreen = document.getElementById('auth-screen');
const appShell = document.getElementById('app-shell');
const authLoadingMsg = document.getElementById('auth-loading-msg');
const authForm = document.getElementById('auth-form');
const authEmail = document.getElementById('auth-email');
const authPassword = document.getElementById('auth-password');
const authServerDetails = document.getElementById('auth-server-details');
const authSbUrl = document.getElementById('auth-sb-url');
const authSbKey = document.getElementById('auth-sb-key');
const authError = document.getElementById('auth-error');
const authSubmitBtn = document.getElementById('auth-submit-btn');
const authLocalBtn = document.getElementById('auth-local-btn');

function showAuthError(message) {
  if (!message) {
    authError.style.display = 'none';
    authError.textContent = '';
    return;
  }
  authError.textContent = message;
  authError.style.display = 'block';
}

function showAuthGate(initialError = '') {
  // Limpiar datos en memoria y DOM mientras esté bloqueado
  state.orders = [];
  state.payments = [];
  state.investments = [];
  mainView.innerHTML = '';

  const cfg = getCloudConfig();
  authSbUrl.value = cfg.url || '';
  authSbKey.value = cfg.anonKey || '';
  authPassword.value = '';

  // Abrir sección de servidor automáticamente si aún no está configurada
  authServerDetails.open = !(cfg.url && cfg.anonKey);
  // Solo permitir modo local si no hay nube configurada
  authLocalBtn.style.display = cfg.url && cfg.anonKey ? 'none' : 'block';

  authLoadingMsg.style.display = 'none';
  authForm.style.display = 'flex';
  showAuthError(initialError);

  appShell.style.display = 'none';
  authScreen.style.display = 'flex';
}

function hideAuthGate() {
  authScreen.style.display = 'none';
  appShell.style.display = 'flex';
  showAuthError('');
}

authForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  showAuthError('');
  authSubmitBtn.disabled = true;
  authSubmitBtn.textContent = 'Verificando...';

  try {
    await signInWithSupabase(
      authEmail.value,
      authPassword.value,
      authSbUrl.value,
      authSbKey.value
    );
    hideAuthGate();
    await refreshData();
    showToast('Sesión iniciada con éxito');
  } catch (err) {
    showAuthError(err.message || 'No se pudo iniciar sesión.');
  } finally {
    authSubmitBtn.disabled = false;
    authSubmitBtn.textContent = 'Iniciar sesión';
  }
});

authLocalBtn?.addEventListener('click', async () => {
  enterLocalMode();
  hideAuthGate();
  await refreshData();
});

let toastTimer = null;

function showToast(message, isError = false) {
  toastEl.textContent = message;
  toastEl.classList.toggle('error', isError);
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
  }, 3000);
}

function openModal(title, htmlContent) {
  modalTitle.textContent = title;
  modalBody.innerHTML = htmlContent;
  modalBackdrop.classList.add('open');
}

function closeModal() {
  modalBackdrop.classList.remove('open');
  modalBody.innerHTML = '';
}

modalCloseBtn.addEventListener('click', closeModal);
modalBackdrop.addEventListener('click', (e) => {
  if (e.target === modalBackdrop) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalBackdrop.classList.contains('open')) closeModal();
});

// Theme init (fondo blanco por defecto)
function applyTheme(theme) {
  const isLight = theme === 'light';
  document.body.classList.toggle('light-theme', isLight);
  localStorage.setItem(STORAGE_KEYS.THEME, theme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', isLight ? '#ffffff' : '#0b1120');
}

applyTheme(localStorage.getItem(STORAGE_KEYS.THEME) || 'light');

// Navigation with iOS directional slide animation
const TAB_ORDER = ['dashboard', 'processes', 'orders', 'invoices', 'investments', 'settings'];

function animateTabTransition(direction) {
  mainView.classList.remove('tab-enter-right', 'tab-enter-left', 'tab-enter-fade');
  // Force reflow so animation replays cleanly every tab switch
  void mainView.offsetWidth;
  if (direction > 0) {
    mainView.classList.add('tab-enter-right');
  } else if (direction < 0) {
    mainView.classList.add('tab-enter-left');
  } else {
    mainView.classList.add('tab-enter-fade');
  }
}

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    const nextTab = btn.dataset.tab;
    if (nextTab === state.tab) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const prevIdx = TAB_ORDER.indexOf(state.tab);
    const nextIdx = TAB_ORDER.indexOf(nextTab);
    state.tab = nextTab;
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b === btn));
    render();
    animateTabTransition(nextIdx - prevIdx);
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
});

ratePillBtn.addEventListener('click', () => openRateModal());

const refreshDataBtn = document.getElementById('refresh-data-btn');
const sidebarSyncStatus = document.getElementById('sidebar-sync-status');
const sidebarToggleBtn = document.getElementById('sidebar-toggle-btn');

// Collapsible desktop sidebar state
if (localStorage.getItem('r5_sidebar_collapsed_v1') === '1') {
  document.body.classList.add('sidebar-collapsed');
}

sidebarToggleBtn?.addEventListener('click', () => {
  const collapsed = document.body.classList.toggle('sidebar-collapsed');
  localStorage.setItem('r5_sidebar_collapsed_v1', collapsed ? '1' : '0');
});

refreshDataBtn?.addEventListener('click', async () => {
  refreshDataBtn.classList.add('spinning');
  await refreshData();
  setTimeout(() => refreshDataBtn.classList.remove('spinning'), 350);
  showToast('Datos actualizados');
});

// =========================================================
// GESTOS NATIVOS iOS: PULL-TO-REFRESH & SWIPE PARA VOLVER/NAVEGAR
// =========================================================
(function setupNativeTouchGestures() {
  const ptrEl = document.getElementById('ptr-indicator');
  const ptrText = document.getElementById('ptr-text');

  let startX = 0;
  let startY = 0;
  let pulling = false;
  let pullDistance = 0;
  let isRefreshing = false;

  document.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      pullDistance = 0;
      pulling =
        !isRefreshing &&
        !modalBackdrop.classList.contains('open') &&
        appShell.style.display !== 'none' &&
        window.scrollY <= 2;
    },
    { passive: true }
  );

  document.addEventListener(
    'touchmove',
    (e) => {
      if (!pulling || !ptrEl) return;
      const dy = e.touches[0].clientY - startY;
      const dx = Math.abs(e.touches[0].clientX - startX);
      if (dy > 14 && dy > dx * 1.4 && window.scrollY <= 2) {
        pullDistance = Math.min(dy * 0.55, 76);
        ptrEl.classList.add('visible');
        ptrEl.style.transform = `translate(-50%, ${pullDistance - 56}px)`;
        if (ptrText) {
          ptrText.textContent =
            pullDistance >= 52 ? 'Suelta para actualizar' : 'Desliza para actualizar';
        }
      } else if (dy <= 0) {
        pulling = false;
        ptrEl.classList.remove('visible');
        ptrEl.style.transform = 'translate(-50%, -80px)';
      }
    },
    { passive: true }
  );

  document.addEventListener(
    'touchend',
    async (e) => {
      // 1. Pull-to-refresh release
      if (pulling && ptrEl) {
        pulling = false;
        if (pullDistance >= 52 && !isRefreshing) {
          isRefreshing = true;
          ptrEl.classList.add('refreshing');
          ptrEl.style.transform = 'translate(-50%, 6px)';
          if (ptrText) ptrText.textContent = 'Actualizando...';
          await refreshData();
          showToast('Datos actualizados');
          setTimeout(() => {
            ptrEl.classList.remove('visible', 'refreshing');
            ptrEl.style.transform = 'translate(-50%, -80px)';
            isRefreshing = false;
          }, 280);
        } else {
          ptrEl.classList.remove('visible');
          ptrEl.style.transform = 'translate(-50%, -80px)';
        }
        return;
      }

      // 2. Horizontal swipe gestures (volver en modal / cambiar pestaña)
      const touch = e.changedTouches?.[0];
      if (!touch) return;
      const dx = touch.clientX - startX;
      const dy = Math.abs(touch.clientY - startY);
      if (Math.abs(dx) < 68 || dy > 65) return;

      // Ignorar swipes sobre filtros con scroll horizontal o inputs
      const target = e.target;
      if (target?.closest?.('.filter-pills, input, textarea, select')) return;

      if (modalBackdrop.classList.contains('open')) {
        // Deslizar a la derecha o izquierda para volver / cerrar modal
        closeModal();
        return;
      }

      if (appShell.style.display === 'none') return;
      const curIdx = TAB_ORDER.indexOf(state.tab);
      if (dx < -68 && curIdx < TAB_ORDER.length - 1) {
        switchTab(TAB_ORDER[curIdx + 1]);
      } else if (dx > 68 && curIdx > 0) {
        switchTab(TAB_ORDER[curIdx - 1]);
      }
    },
    { passive: true }
  );
})();

function updateHeader() {
  headerRateValue.textContent = formatVES(state.exchangeRate);
  const mode = getStorageMode();
  const statusHtml =
    mode === 'cloud'
      ? `<span class="status-dot cloud"></span><span>Nube Supabase</span>`
      : `<span class="status-dot local"></span><span>Modo local</span>`;
  syncStatusLabel.innerHTML = statusHtml;
  if (sidebarSyncStatus) sidebarSyncStatus.innerHTML = statusHtml;
}

async function refreshData() {
  try {
    const data = await loadAllData();
    state.exchangeRate = data.exchangeRate || DEFAULT_EXCHANGE_RATE;
    state.orders = data.orders || [];
    state.payments = data.payments || [];
    state.investments = data.investments || [];
    state.processes = data.processes || [];
    state.invoices = data.invoices || [];
    state.abonos = data.abonos || [];
    state.loading = false;
    updateHeader();
    render();
  } catch (err) {
    state.loading = false;
    showToast(err.message || 'Error cargando datos', true);
    render();
  }
}

function render() {
  updateHeader();
  if (state.loading) {
    mainView.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">⏳</div>
        <h3>Cargando tus datos...</h3>
      </div>
    `;
    return;
  }

  if (state.tab === 'dashboard') renderDashboard();
  else if (state.tab === 'processes') renderProcessesTab();
  else if (state.tab === 'orders') renderOrdersTab();
  else if (state.tab === 'invoices') renderInvoicesTab();
  else if (state.tab === 'investments') renderInvestmentsTab();
  else if (state.tab === 'settings') renderSettingsTab();
}

// Cruce automático entre Pedidos Ganados, Facturas emitidas y Compras (costos)
function computeOrderDeliveryStats(order, invoices = [], investments = []) {
  const totalUsd = round2(Number(order.amount_usd) || 0);
  const descUpper = String(order.description || '').toUpperCase();
  const sapUpper = String(order.invoice_number || '').trim().toUpperCase();

  const linkedInvoices = (invoices || []).filter((inv) => {
    if (inv.order_id && inv.order_id === order.id) return true;
    const procNum = String(inv.process_number || '').trim().toUpperCase();
    if (procNum.length >= 5 && descUpper.includes(procNum)) return true;
    const invSap = String(inv.sap_order_number || '').trim().toUpperCase();
    if (sapUpper && invSap && sapUpper === invSap) return true;
    return false;
  });

  const invoicedUsd = round2(
    linkedInvoices.reduce((s, inv) => s + (Number(inv.amount_usd) || 0), 0)
  );
  const remainingDeliveryUsd =
    order.status === 'completado' || order.status === 'cancelado'
      ? 0
      : round2(Math.max(0, totalUsd - invoicedUsd));
  const pctDelivered =
    totalUsd > 0
      ? Math.min(100, Math.round((invoicedUsd / totalUsd) * 100))
      : order.status === 'completado'
      ? 100
      : 0;

  const orderInvestments = (investments || []).filter((i) => i.order_id === order.id);
  const investedUsd = round2(
    orderInvestments.reduce((s, i) => s + (Number(i.amount_usd) || 0), 0)
  );
  const profitUsd = round2(totalUsd - investedUsd);

  return {
    totalUsd,
    linkedInvoices,
    invoicedUsd,
    remainingDeliveryUsd,
    pctDelivered,
    orderInvestments,
    investedUsd,
    profitUsd
  };
}

// =========================================================
// TAB 1: DASHBOARD (INICIO)
// =========================================================
function renderDashboard() {
  const stats = computeDashboardStats(state.orders, state.payments, state.investments);
  const mode = getStorageMode();

  const pendingOrders = state.orders
    .filter((o) => o.status !== 'cancelado')
    .map((o) => ({ order: o, st: computeOrderStats(o, state.payments, state.investments) }))
    .filter(({ order, st }) => order.status === 'pendiente' || order.status === 'en_proceso' || st.pendingUsd > 0.01)
    .slice(0, 6);

  const cloudBanner =
    mode === 'local'
      ? `
      <div class="info-banner">
        <div>
          <strong>☁️ Nube lista para conectar</strong><br/>
          <span class="helper-text" style="color: var(--text-muted)">Estás en modo local. Conecta Supabase en Ajustes para sincronizar teléfono y PC.</span>
        </div>
        <button class="btn btn-sm btn-indigo" id="go-cloud-btn">Conectar</button>
      </div>
    `
      : '';

  const methodsHtml =
    stats.paymentsByMethod.length > 0
      ? stats.paymentsByMethod
          .map(
            (m) => `
        <div class="method-row">
          <div class="method-name">
            <span>${escapeHTML(m.method)}</span>
            <span class="method-count">(${m.count} ${m.count === 1 ? 'pago' : 'pagos'})</span>
          </div>
          <div style="text-align:right">
            <div class="fw-700 text-emerald">${formatUSD(m.usd)}</div>
            <div class="helper-text">${formatVES(m.usd * state.exchangeRate)}</div>
          </div>
        </div>
      `
          )
          .join('')
      : `<div class="helper-text">Aún no has registrado abonos. Cuando registres un pago verás aquí de dónde entró la plata.</div>`;

  const pendingListHtml =
    pendingOrders.length > 0
      ? pendingOrders.map(({ order, st }) => renderOrderCardHTML(order, st)).join('')
      : `
      <div class="empty-state">
        <div class="empty-state-icon">📋</div>
        <h3>Sin pedidos pendientes</h3>
        <p>Registra el primer pedido que te ganaste para llevar el control de abonos, deuda y ganancia.</p>
        <button class="btn btn-primary btn-sm" id="empty-new-order-btn">+ Nuevo pedido</button>
      </div>
    `;

  const activeProcesses = (state.processes || [])
    .filter((p) => p.status === 'por_cotizar' || p.status === 'cotizado')
    .sort((a, b) => (a.deadline_date || '9999-12-31').localeCompare(b.deadline_date || '9999-12-31'))
    .slice(0, 4);

  const upcomingProcessesHtml =
    activeProcesses.length > 0
      ? `
      <section>
        <div class="section-header">
          <h3 class="section-title">📅 Próximos vencimientos (${activeProcesses.length})</h3>
          <button class="link-btn" id="see-all-processes-btn">Ver procesos →</button>
        </div>
        <div class="card" style="padding:12px;">
          <div class="deadline-strip">
            ${activeProcesses
              .map((p) => {
                const dl = getDaysUntilDeadline(p.deadline_date);
                const dParts = p.deadline_date ? p.deadline_date.split('T')[0].split('-') : null;
                const dayNum = dParts ? dParts[2] : '--';
                const monthShort = dParts
                  ? ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'][
                      Number(dParts[1]) - 1
                    ] || ''
                  : '';
                return `
                  <div class="deadline-row" data-dash-proc-id="${p.id}">
                    <div style="display:flex; align-items:center; gap:10px; min-width:0;">
                      <div class="deadline-date-pill">
                        <strong>${dayNum}</strong>
                        <span>${monthShort}</span>
                      </div>
                      <div style="min-width:0;">
                        <div style="font-weight:700; font-size:13.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                          ${escapeHTML(p.process_number)} · ${escapeHTML(p.title)}
                        </div>
                        <div class="helper-text" style="margin:0;">${escapeHTML(p.process_type)}</div>
                      </div>
                    </div>
                    <span class="badge ${dl.color}" style="flex-shrink:0;">${dl.label}</span>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      </section>
    `
      : '';

  // Finanzas reales basadas en FACTURAS emitidas, PEDIDOS POR ENTREGAR y ABONOS recibidos
  const totalFacturadoUsd = round2(
    (state.invoices || []).reduce((acc, inv) => acc + (Number(inv.amount_usd) || 0), 0)
  );
  const totalAbonosUsd = round2(
    (state.abonos || []).reduce((acc, ab) => acc + (Number(ab.amount_usd) || 0), 0) +
      stats.totalPaidUsd
  );
  const totalPorCobrarRealUsd = round2(Math.max(0, totalFacturadoUsd - totalAbonosUsd));

  const ordersToDeliver = (state.orders || [])
    .filter((o) => o.status !== 'cancelado' && o.status !== 'completado')
    .map((o) => ({ order: o, del: computeOrderDeliveryStats(o, state.invoices, state.investments) }))
    .filter(({ del }) => del.remainingDeliveryUsd > 0.01);

  const totalPorEntregarUsd = round2(
    ordersToDeliver.reduce((acc, { del }) => acc + del.remainingDeliveryUsd, 0)
  );

  // Ganancia estimada = (Facturado + Lo que falta por entregar de pedidos ganados) - Invertido (Compras)
  const gananciaEstimadaRealUsd = round2(
    totalFacturadoUsd + totalPorEntregarUsd - stats.totalInvestedUsd
  );
  const flujoRealUsd = round2(totalAbonosUsd - stats.totalInvestedUsd);

  mainView.innerHTML = `
    ${cloudBanner}
    ${upcomingProcessesHtml}

    <div class="kpi-grid">
      <div class="kpi-card amber" id="kpi-go-invoices" style="cursor:pointer;">
        <span class="kpi-label">Me deben (Facturado)</span>
        <span class="kpi-value">${formatUSD(totalPorCobrarRealUsd)}</span>
        <span class="kpi-sub">Facturado: ${formatUSD(totalFacturadoUsd)}</span>
      </div>

      <div class="kpi-card blue" id="kpi-go-orders" style="cursor:pointer;">
        <span class="kpi-label">Pedidos por entregar</span>
        <span class="kpi-value">${formatUSD(totalPorEntregarUsd)}</span>
        <span class="kpi-sub">${ordersToDeliver.length} ${ordersToDeliver.length === 1 ? 'pedido activo' : 'pedidos activos'}</span>
      </div>

      <div class="kpi-card emerald" id="kpi-go-abonos" style="cursor:pointer;">
        <span class="kpi-label">Me han pagado (Abonos)</span>
        <span class="kpi-value">${formatUSD(totalAbonosUsd)}</span>
        <span class="kpi-sub">${formatVES(totalAbonosUsd * state.exchangeRate)}</span>
      </div>

      <div class="kpi-card rose">
        <span class="kpi-label">Invertido (Compras)</span>
        <span class="kpi-value">${formatUSD(stats.totalInvestedUsd)}</span>
        <span class="kpi-sub">${formatVES(stats.totalInvestedUsd * state.exchangeRate)}</span>
      </div>

      <div class="kpi-card indigo kpi-span-full">
        <span class="kpi-label">Ganancia estimada total</span>
        <span class="kpi-value">${formatUSD(gananciaEstimadaRealUsd)}</span>
        <span class="kpi-sub">Facturado + Por entregar − Compras · Flujo en mano: ${formatUSD(flujoRealUsd)}</span>
      </div>
    </div>

    <div class="quick-actions">
      <button class="btn btn-primary" id="quick-new-invoice">+ Nueva factura</button>
      <button class="btn btn-emerald" id="quick-new-abono">+ Registrar abono</button>
    </div>

    <section>
      <div class="section-header">
        <h3 class="section-title">Pedidos por entregar (${ordersToDeliver.length})</h3>
        <button class="link-btn" id="see-all-orders-btn">Ver todos →</button>
      </div>
      <div class="list-stack">
        ${pendingListHtml}
      </div>
    </section>

    <section>
      <div class="section-header">
        <h3 class="section-title">De dónde me han pagado</h3>
      </div>
      <div class="card">
        ${methodsHtml}
      </div>
    </section>
  `;

  document.getElementById('go-cloud-btn')?.addEventListener('click', () => switchTab('settings'));
  document.getElementById('kpi-go-invoices')?.addEventListener('click', () => {
    state.invoiceSubTab = 'facturas';
    switchTab('invoices');
  });
  document.getElementById('kpi-go-orders')?.addEventListener('click', () => switchTab('orders'));
  document.getElementById('kpi-go-abonos')?.addEventListener('click', () => {
    state.invoiceSubTab = 'abonos';
    switchTab('invoices');
  });
  document.getElementById('quick-new-invoice')?.addEventListener('click', () => openInvoiceFormModal());
  document.getElementById('quick-new-abono')?.addEventListener('click', () => openAbonoFormModal());
  document.getElementById('empty-new-order-btn')?.addEventListener('click', () => openOrderFormModal());
  document.getElementById('see-all-orders-btn')?.addEventListener('click', () => switchTab('orders'));
  document.getElementById('see-all-processes-btn')?.addEventListener('click', () => switchTab('processes'));
  document.querySelectorAll('[data-dash-proc-id]').forEach((row) => {
    row.addEventListener('click', () => openProcessDetailModal(row.dataset.dashProcId));
  });

  attachOrderCardListeners();
}

function switchTab(tabName) {
  const prevIdx = TAB_ORDER.indexOf(state.tab);
  const nextIdx = TAB_ORDER.indexOf(tabName);
  state.tab = tabName;
  document.querySelectorAll('.nav-item').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  render();
  if (prevIdx !== nextIdx) animateTabTransition(nextIdx - prevIdx);
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// =========================================================
// TAB: PROCESOS / LICITACIONES (PDF, CALENDARIO Y GOOGLE DOCS)
// =========================================================
function getProcessStatusInfo(statusVal) {
  return PROCESS_STATUSES.find((s) => s.value === statusVal) || PROCESS_STATUSES[0];
}

function renderProcessesTab() {
  const q = state.processSearch.trim().toLowerCase();
  const filtered = (state.processes || []).filter((p) => {
    const matchFilter =
      state.processFilter === 'todos'
        ? true
        : state.processFilter === 'pendientes'
        ? p.status === 'por_cotizar' || p.status === 'cotizado'
        : p.status === state.processFilter;
    const matchQuery =
      !q ||
      (p.process_number || '').toLowerCase().includes(q) ||
      (p.petition_number || '').toLowerCase().includes(q) ||
      (p.title || '').toLowerCase().includes(q) ||
      (p.analyst_name || '').toLowerCase().includes(q);
    return matchFilter && matchQuery;
  });

  const sorted = [...filtered].sort((a, b) =>
    (a.deadline_date || '9999-12-31').localeCompare(b.deadline_date || '9999-12-31')
  );

  const allProcesses = state.processes || [];
  const pendingCount = allProcesses.filter(
    (p) => p.status === 'por_cotizar' || p.status === 'cotizado'
  ).length;
  const toQuoteCount = allProcesses.filter((p) => p.status === 'por_cotizar').length;

  const filterPills = [
    { value: 'pendientes', label: 'Pendientes', badge: pendingCount },
    { value: 'entregado', label: 'Entregado', badge: 0 },
    { value: 'ganado', label: 'Ganados', badge: 0 },
    { value: 'por_cotizar', label: 'Por cotizar', badge: toQuoteCount },
    { value: 'cotizado', label: 'Cotizado', badge: 0 },
    { value: 'todos', label: 'Todos', badge: 0 }
  ];

  const listHtml = sorted.length
    ? sorted
        .map((p) => {
          const stInfo = getProcessStatusInfo(p.status);
          const dl = getDaysUntilDeadline(p.deadline_date);
          const itemCount = Array.isArray(p.items) ? p.items.length : 0;
          const offerText =
            Number(p.offer_base_bs) > 0
              ? `Oferta: Bs. ${formatBsNumber(p.offer_base_bs)}`
              : Number(p.base_budget_bs) > 0
              ? `Base pliego: Bs. ${formatBsNumber(p.base_budget_bs)}`
              : 'Sin monto aún';

          return `
            <div class="order-card" data-proc-id="${p.id}">
              <div class="order-card-top">
                <div style="min-width:0;">
                  <div class="order-client">${escapeHTML(p.process_number || 'SIN N.º')}</div>
                  <div class="order-desc">${escapeHTML(p.title)}</div>
                </div>
                <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px; flex-shrink:0;">
                  <span class="badge ${stInfo.color}">${stInfo.label}</span>
                  ${p.status === 'por_cotizar' || p.status === 'cotizado' ? `<span class="badge ${dl.color}">${dl.label}</span>` : ''}
                </div>
              </div>
              <div class="order-meta">
                <span>${escapeHTML(p.process_type)}</span>
                ${p.deadline_date ? `<span>📅 Cierre: ${formatDateShort(p.deadline_date)}</span>` : ''}
                ${itemCount > 0 ? `<span>📦 ${itemCount} ítem${itemCount === 1 ? '' : 's'}</span>` : ''}
                ${p.google_doc_url ? `<span>📄 Doc listo</span>` : ''}
              </div>
              <div class="order-money-row" style="margin-top:6px;">
                <span class="helper-text" style="margin:0;">${escapeHTML(p.entity || 'C.V.G VENALUM, C.A.')}</span>
                <span class="money-total" style="font-size:13.5px;">${offerText}</span>
              </div>
            </div>
          `;
        })
        .join('')
    : `
      <div class="empty-state">
        <div class="empty-state-icon">📑</div>
        <h3>Sin procesos registrados</h3>
        <p>Sube el PDF de un pliego de Venalum y la app extraerá automáticamente las fechas, proceso y productos sin ocupar espacio en tu base de datos.</p>
      </div>
    `;

  mainView.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
      <h2 style="margin:0; font-size:20px;">Procesos</h2>
      <button class="btn btn-primary btn-sm" id="new-process-manual-btn">+ Manual</button>
    </div>

    <button class="pdf-drop-btn" id="upload-pliego-btn">
      <div class="pdf-drop-icon">📄</div>
      <div style="min-width:0;">
        <strong style="display:block; font-size:14.5px;">Subir Pliego PDF (Venalum)</strong>
        <span class="helper-text" style="margin:0;">Extrae fecha, N.º proceso y productos en tu dispositivo sin guardar el PDF.</span>
      </div>
    </button>
    <input type="file" id="pliego-pdf-input" accept="application/pdf" style="display:none;" />

    <div class="search-box">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.3-4.3"></path>
      </svg>
      <input type="search" id="process-search-input" placeholder="Buscar proceso, petición, producto o analista..." value="${escapeHTML(state.processSearch)}" />
    </div>

    <div class="filter-pills">
      ${filterPills
        .map(
          (f) => `
          <button class="pill ${state.processFilter === f.value ? 'active' : ''}" data-proc-filter="${f.value}">
            ${f.label}
            ${f.badge > 0 ? `<span class="pill-notif-badge">${f.badge}</span>` : ''}
          </button>
        `
        )
        .join('')}
    </div>

    <div class="list-stack">
      ${listHtml}
    </div>
  `;

  const pdfInput = document.getElementById('pliego-pdf-input');
  document.getElementById('upload-pliego-btn')?.addEventListener('click', () => pdfInput?.click());
  pdfInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const btn = document.getElementById('upload-pliego-btn');
    const origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<div class="pdf-drop-icon">⏳</div><div><strong>Leyendo PDF localmente...</strong><div class="helper-text" style="margin:0;">Extrayendo datos del pliego (sin subir el archivo).</div></div>`;
    try {
      const parsed = await parseVenalumPDF(file);
      showToast('Pliego leído correctamente — revisa y guarda');
      openProcessFormModal(null, parsed);
    } catch (err) {
      showToast(`No se pudo leer el PDF: ${err.message}`, true);
    } finally {
      btn.disabled = false;
      btn.innerHTML = origHtml;
      pdfInput.value = '';
    }
  });

  document.getElementById('new-process-manual-btn')?.addEventListener('click', () => openProcessFormModal());

  document.getElementById('process-search-input')?.addEventListener('input', (e) => {
    state.processSearch = e.target.value;
    renderProcessesTab();
    const input = document.getElementById('process-search-input');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  });

  document.querySelectorAll('[data-proc-filter]').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.processFilter = pill.dataset.procFilter;
      renderProcessesTab();
    });
  });

  document.querySelectorAll('.order-card[data-proc-id]').forEach((card) => {
    card.addEventListener('click', () => openProcessDetailModal(card.dataset.procId));
  });
}

function openProcessFormModal(existingProc = null, prefill = null) {
  const isEdit = Boolean(existingProc?.id);
  const src = existingProc || prefill || {};
  const items = Array.isArray(src.items) ? [...src.items] : [];
  const defaultRate = Number(src.bcv_rate) || state.exchangeRate;

  const renderItemsInputs = () => {
    if (!items.length) {
      return `<div class="helper-text" style="text-align:center; padding:8px;">Sin productos agregados aún.</div>`;
    }
    return items
      .map(
        (it, idx) => `
        <div class="proc-item-card" data-item-idx="${idx}">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <strong style="font-size:13px;">${escapeHTML(it.description || 'Producto')}</strong>
            <button type="button" class="btn btn-danger btn-sm" data-remove-item="${idx}" style="padding:4px 8px;">✕</button>
          </div>
          <div class="helper-text" style="margin:0;">
            Cant: <strong>${it.qty || 1} ${escapeHTML(it.unit || 'c/u')}</strong>
            ${it.material ? ` · Mat: ${escapeHTML(it.material)}` : ''}
          </div>
          ${it.detail ? `<div class="helper-text" style="margin:0;">${escapeHTML(it.detail)}</div>` : ''}
        </div>
      `
      )
      .join('');
  };

  openModal(
    isEdit ? 'Editar Proceso' : prefill ? 'Nuevo Proceso (desde PDF)' : 'Nuevo Proceso',
    `
    <form class="form-stack" id="process-form">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">N.º de Proceso *</label>
          <input type="text" class="input" id="pf-number" required placeholder="Ej: CDV1526061" value="${escapeHTML(src.process_number || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">N.º Petición de Oferta</label>
          <input type="text" class="input" id="pf-petition" placeholder="Ej: 6201474970" value="${escapeHTML(src.petition_number || '')}" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Nombre / Referencia del Proceso *</label>
        <input type="text" class="input" id="pf-title" required placeholder="Ej: ADQUISICIÓN DE CALIBRADOR" value="${escapeHTML(src.title || '')}" />
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Tipo de Licitación</label>
          <select class="select" id="pf-type">
            ${PROCESS_TYPES.map(
              (t) => `<option value="${escapeHTML(t)}" ${src.process_type === t ? 'selected' : ''}>${escapeHTML(t)}</option>`
            ).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Estado</label>
          <select class="select" id="pf-status">
            ${PROCESS_STATUSES.map(
              (s) => `<option value="${s.value}" ${(src.status || 'por_cotizar') === s.value ? 'selected' : ''}>${s.label}</option>`
            ).join('')}
          </select>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Fecha límite (Cierre)</label>
          <input type="date" class="input" id="pf-deadline" value="${src.deadline_date ? String(src.deadline_date).split('T')[0] : ''}" />
        </div>
        <div class="form-group">
          <label class="form-label">Fecha de presentación</label>
          <input type="date" class="input" id="pf-pres-date" value="${src.presentation_date ? String(src.presentation_date).split('T')[0] : src.deadline_date ? String(src.deadline_date).split('T')[0] : todayISO()}" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Ente / Cliente</label>
        <input type="text" class="input" id="pf-entity" value="${escapeHTML(src.entity || 'C.V.G VENALUM, C.A.')}" />
      </div>

      <div class="divider"></div>
      <strong style="font-size:13.5px;">💰 Datos para las Cartas (Base Imponible y BCV)</strong>

      <div class="form-group">
        <label class="form-label">Tu Monto Ofertado — Base Imponible sin IVA (Bs.)</label>
        <input type="text" inputmode="decimal" autocomplete="off" class="input" id="pf-offer-base" placeholder="Ej: 9.120.870,00" value="${Number(src.offer_base_bs) > 0 ? formatBsNumber(src.offer_base_bs) : ''}" />
      </div>

      <div class="calc-preview-box" id="pf-calc-preview"></div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Tasa BCV (Bs/USD)</label>
          <input type="text" inputmode="decimal" autocomplete="off" class="input" id="pf-bcv-rate" value="${defaultRate > 0 ? formatBsNumber(defaultRate) : ''}" />
        </div>
        <div class="form-group">
          <label class="form-label">Fecha Tasa BCV</label>
          <input type="date" class="input" id="pf-bcv-date" value="${src.bcv_date ? String(src.bcv_date).split('T')[0] : todayISO()}" />
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Analista de Compras</label>
          <input type="text" class="input" id="pf-analyst" placeholder="Ej: TAMARA GARCIA" value="${escapeHTML(src.analyst_name || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">Presupuesto Base Pliego (Bs.)</label>
          <input type="text" inputmode="decimal" autocomplete="off" class="input" id="pf-base-budget" placeholder="Ej: 3.639.085,36" value="${Number(src.base_budget_bs) > 0 ? formatBsNumber(src.base_budget_bs) : ''}" />
        </div>
      </div>

      <div class="divider"></div>
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <strong style="font-size:13.5px;">📦 Productos del Pliego (${items.length})</strong>
        <button type="button" class="btn btn-secondary btn-sm" id="pf-add-item-btn">+ Ítem</button>
      </div>
      <div id="pf-items-container" style="display:flex; flex-direction:column; gap:8px;">
        ${renderItemsInputs()}
      </div>

      <div class="form-group">
        <label class="form-label">Notas</label>
        <textarea class="textarea" id="pf-notes" placeholder="Observaciones, proveedores consultados, etc.">${escapeHTML(src.notes || '')}</textarea>
      </div>

      <div style="display:flex; gap:8px;">
        <button type="submit" class="btn btn-primary btn-full">${isEdit ? 'Guardar cambios' : 'Guardar proceso'}</button>
        ${isEdit ? `<button type="button" class="btn btn-danger" id="pf-delete-btn">Eliminar</button>` : ''}
      </div>
    </form>
  `
  );

  const offerInput = document.getElementById('pf-offer-base');
  const bcvRateInput = document.getElementById('pf-bcv-rate');
  const baseBudgetInput = document.getElementById('pf-base-budget');
  const calcPreview = document.getElementById('pf-calc-preview');

  function updateCalcPreview(numericVal) {
    const val = typeof numericVal === 'number' ? numericVal : parseVEInput(offerInput.value);
    if (val <= 0) {
      calcPreview.innerHTML = `<div class="helper-text" style="margin:0;">Ingresa tu Base Imponible en Bs. para calcular automáticamente el 1,5% (Mantenimiento), 3% (Resp. Social) y los textos en letras.</div>`;
      return;
    }
    const c = computeProcessCalculations(val);
    calcPreview.innerHTML = `
      <div>
        <div class="calc-row"><strong>Carta 1 — Base Imponible</strong><strong>Bs. ${c.baseFormatted}</strong></div>
        <div class="calc-words">${c.baseWords}</div>
      </div>
      <div>
        <div class="calc-row"><strong>Carta 2 — Mantenimiento (1,5%)</strong><strong class="text-amber">Bs. ${c.maintenance15Formatted}</strong></div>
        <div class="calc-words">${c.maintenance15Words}</div>
      </div>
      <div>
        <div class="calc-row"><strong>Carta 3 — Resp. Social (3%)</strong><strong class="text-emerald">Bs. ${c.crs3Formatted}</strong></div>
        <div class="calc-words">${c.crs3Words}</div>
      </div>
      <div class="divider"></div>
      <div class="calc-row"><span class="text-muted">IVA 16%: Bs. ${c.iva16Formatted}</span><strong>Total c/IVA: Bs. ${c.totalWithIvaFormatted}</strong></div>
    `;
  }

  attachVEMoneyMask(offerInput, updateCalcPreview);
  attachVEMoneyMask(bcvRateInput);
  attachVEMoneyMask(baseBudgetInput);
  updateCalcPreview();

  const itemsContainer = document.getElementById('pf-items-container');
  function rebindItems() {
    itemsContainer.innerHTML = renderItemsInputs();
    itemsContainer.querySelectorAll('[data-remove-item]').forEach((btn) => {
      btn.addEventListener('click', () => {
        items.splice(Number(btn.dataset.removeItem), 1);
        rebindItems();
      });
    });
  }
  rebindItems();

  document.getElementById('pf-add-item-btn')?.addEventListener('click', () => {
    const desc = prompt('Descripción del producto:');
    if (!desc || !desc.trim()) return;
    const qty = Number(prompt('Cantidad:', '1')) || 1;
    const unit = prompt('Unidad (ej: c/u, pza, caja):', 'c/u') || 'c/u';
    items.push({ pos: '', material: '', description: desc.trim(), qty, unit: unit.trim(), detail: '' });
    rebindItems();
  });

  document.getElementById('pf-delete-btn')?.addEventListener('click', async () => {
    if (!confirm('¿Eliminar este proceso?')) return;
    try {
      await deleteProcess(existingProc.id);
      closeModal();
      await refreshData();
      showToast('Proceso eliminado');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('process-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const saved = await saveProcess({
        id: existingProc?.id,
        process_number: document.getElementById('pf-number').value,
        petition_number: document.getElementById('pf-petition').value,
        process_type: document.getElementById('pf-type').value,
        title: document.getElementById('pf-title').value,
        entity: document.getElementById('pf-entity').value,
        status: document.getElementById('pf-status').value,
        deadline_date: document.getElementById('pf-deadline').value || null,
        presentation_date: document.getElementById('pf-pres-date').value || null,
        bcv_rate: parseVEInput(document.getElementById('pf-bcv-rate').value),
        bcv_date: document.getElementById('pf-bcv-date').value || null,
        base_budget_bs: parseVEInput(document.getElementById('pf-base-budget').value),
        offer_base_bs: parseVEInput(document.getElementById('pf-offer-base').value),
        analyst_name: document.getElementById('pf-analyst').value,
        analyst_contact: src.analyst_contact || '',
        items,
        google_doc_url: existingProc?.google_doc_url || '',
        notes: document.getElementById('pf-notes').value
      });
      closeModal();
      await refreshData();
      showToast(isEdit ? 'Proceso actualizado' : 'Proceso guardado');
      if (saved?.id) openProcessDetailModal(saved.id);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function openProcessDetailModal(processId) {
  const proc = (state.processes || []).find((p) => p.id === processId);
  if (!proc) return;

  const stInfo = getProcessStatusInfo(proc.status);
  const dl = getDaysUntilDeadline(proc.deadline_date);
  const calc = computeProcessCalculations(proc.offer_base_bs);
  const items = Array.isArray(proc.items) ? proc.items : [];
  const docsCfg = getDocsConfig();

  const itemsHtml = items.length
    ? items
        .map((it) => {
          const query = `${it.description || ''} ${it.detail || ''}`.trim();
          return `
            <div class="proc-item-card">
              <div style="font-weight:700; font-size:13.5px;">${escapeHTML(it.description)}</div>
              <div class="helper-text" style="margin:0;">
                Cantidad: <strong>${it.qty || 1} ${escapeHTML(it.unit || 'c/u')}</strong>
                ${it.material ? ` · Código: ${escapeHTML(it.material)}` : ''}
              </div>
              ${it.detail ? `<div class="helper-text" style="margin:0;">${escapeHTML(it.detail)}</div>` : ''}
              <div class="search-chips">
                <a class="search-chip" href="${buildMercadoLibreUrl(it.description)}" target="_blank" rel="noopener">🟡 MercadoLibre</a>
                <a class="search-chip" href="${buildGoogleSearchUrl(query)}" target="_blank" rel="noopener">🔍 Google</a>
              </div>
            </div>
          `;
        })
        .join('')
    : `<div class="helper-text">No hay productos registrados en este proceso.</div>`;

  openModal(
    `${proc.process_number || 'Proceso'}`,
    `
    <div style="display:flex; flex-direction:column; gap:14px;">
      <div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:6px;">
          <span class="badge ${stInfo.color}">${stInfo.label}</span>
          <span class="badge ${dl.color}">📅 ${dl.label}</span>
          <span class="badge slate">${escapeHTML(proc.process_type)}</span>
        </div>
        <h3 style="margin:0; font-size:17px;">${escapeHTML(proc.title)}</h3>
        <div class="helper-text" style="margin-top:4px;">
          ${escapeHTML(proc.entity || 'C.V.G VENALUM, C.A.')}
          ${proc.petition_number ? ` · Petición N.º <strong>${escapeHTML(proc.petition_number)}</strong>` : ''}
          ${proc.deadline_date ? `<br/>Cierre: <strong>${formatDateFull(proc.deadline_date)}</strong>` : ''}
          ${proc.analyst_name ? `<br/>Analista: ${escapeHTML(proc.analyst_name)} ${proc.analyst_contact ? `(${escapeHTML(proc.analyst_contact)})` : ''}` : ''}
        </div>
      </div>

      <div style="display:flex; flex-direction:column; gap:6px;">
        <span class="form-label" style="margin:0;">Estado rápido</span>
        <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px;">
          ${[
            { value: 'por_cotizar', label: 'Por cotizar' },
            { value: 'cotizado', label: 'Cotizado' },
            { value: 'entregado', label: 'Entregado' }
          ]
            .map(
              (s) => `
              <button type="button" class="pill ${proc.status === s.value ? 'active' : ''}" data-quick-status="${s.value}" style="text-align:center; padding:9px 6px;">
                ${s.label}
              </button>
            `
            )
            .join('')}
        </div>
      </div>

      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button class="btn btn-secondary btn-sm" id="pd-ics-btn" style="flex:1;">📅 Al Calendario</button>
        <button class="btn btn-secondary btn-sm" id="pd-edit-btn" style="flex:1;">✏️ Editar</button>
        <button class="btn btn-danger btn-sm" id="pd-delete-btn" title="Eliminar proceso">🗑️</button>
      </div>

      <div class="calc-preview-box">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong>📄 Datos para las 8 Cartas</strong>
          <span class="helper-text" style="margin:0;">BCV: Bs. ${formatBsNumber(proc.bcv_rate || state.exchangeRate)}</span>
        </div>
        ${
          calc.base > 0
            ? `
          <div>
            <div class="calc-row"><span>1. Base Imponible</span><strong>Bs. ${calc.baseFormatted}</strong></div>
            <div class="calc-words">${calc.baseWords}</div>
          </div>
          <div>
            <div class="calc-row"><span>2. Mantenimiento (1,5%)</span><strong class="text-amber">Bs. ${calc.maintenance15Formatted}</strong></div>
            <div class="calc-words">${calc.maintenance15Words}</div>
          </div>
          <div>
            <div class="calc-row"><span>3. Resp. Social (3%)</span><strong class="text-emerald">Bs. ${calc.crs3Formatted}</strong></div>
            <div class="calc-words">${calc.crs3Words}</div>
          </div>
          <div class="divider"></div>
          <div class="calc-row"><span class="text-muted">Presentación: ${formatSpanishLongDate(proc.presentation_date || proc.deadline_date || todayISO())}</span><strong>c/IVA: Bs. ${calc.totalWithIvaFormatted}</strong></div>
        `
            : `<div class="helper-text" style="margin:0;">Pulsa <strong>Editar</strong> e ingresa tu <strong>Base Imponible en Bs.</strong> para calcular los montos y generar las cartas en Google Docs.</div>`
        }
      </div>

      <div style="display:flex; flex-direction:column; gap:8px;">
        ${
          proc.google_doc_url
            ? (() => {
                const docIdMatch = String(proc.google_doc_url).match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
                const pdfExportUrl = docIdMatch
                  ? `https://docs.google.com/document/d/${docIdMatch[1]}/export?format=pdf`
                  : '';
                return `
                  <div style="display:flex; gap:8px;">
                    <a href="${escapeHTML(proc.google_doc_url)}" target="_blank" rel="noopener" class="btn btn-indigo" style="flex:1; text-decoration:none;">📂 Editar en Docs</a>
                    ${
                      pdfExportUrl
                        ? `<a href="${escapeHTML(pdfExportUrl)}" target="_blank" rel="noopener" class="btn btn-secondary" style="flex:1; text-decoration:none;">⬇️ Exportar PDF</a>`
                        : ''
                    }
                  </div>
                `;
              })()
            : ''
        }
        <button class="btn btn-primary btn-full" id="pd-generate-doc-btn">
          ${proc.google_doc_url ? '🔄 Regenerar copia en Google Docs' : '📄 Generar 8 Cartas en Google Docs'}
        </button>
        ${
          !docsCfg.scriptUrl
            ? `<div class="helper-text" style="text-align:center; margin:0;">Configura tu Google Apps Script en <strong>Ajustes</strong> para activar la generación automática.</div>`
            : ''
        }
      </div>

      <div>
        <strong style="display:block; margin-bottom:8px; font-size:14px;">📦 Productos a cotizar (${items.length})</strong>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${itemsHtml}
        </div>
      </div>

      ${
        proc.status !== 'ganado'
          ? `<button class="btn btn-emerald btn-full" id="pd-convert-order-btn">🏆 ¡Ganamos! Pasar a Pedidos</button>`
          : ''
      }
    </div>
  `
  );

  document.querySelectorAll('[data-quick-status]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const nextStatus = btn.dataset.quickStatus;
      if (nextStatus === proc.status) return;
      try {
        await saveProcess({ ...proc, status: nextStatus });
        await refreshData();
        const label = getProcessStatusInfo(nextStatus).label;
        showToast(`Estado actualizado a: ${label}`);
        openProcessDetailModal(proc.id);
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  document.getElementById('pd-edit-btn')?.addEventListener('click', () => openProcessFormModal(proc));

  document.getElementById('pd-delete-btn')?.addEventListener('click', async () => {
    if (!confirm(`¿Eliminar el proceso "${proc.process_number || proc.title}"?`)) return;
    try {
      await deleteProcess(proc.id);
      closeModal();
      await refreshData();
      showToast('Proceso eliminado');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('pd-ics-btn')?.addEventListener('click', () => {
    try {
      downloadProcessICS(proc);
      showToast('Evento de calendario descargado');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('pd-generate-doc-btn')?.addEventListener('click', async () => {
    if (Number(proc.offer_base_bs) <= 0) {
      showToast('Primero edita el proceso e ingresa tu Base Imponible en Bs.', true);
      return;
    }
    const btn = document.getElementById('pd-generate-doc-btn');
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Generando en Google Drive...';
    try {
      const res = await generateGoogleDocForProcess(proc, getDocsConfig());
      await saveProcess({ ...proc, google_doc_url: res.docUrl, status: proc.status === 'por_cotizar' ? 'cotizado' : proc.status });
      await refreshData();
      showToast('¡Cartas creadas en Google Docs!');
      openProcessDetailModal(proc.id);
      if (res.docUrl) window.open(res.docUrl, '_blank', 'noopener');
    } catch (err) {
      showToast(err.message, true);
      btn.disabled = false;
      btn.textContent = origText;
    }
  });

  document.getElementById('pd-convert-order-btn')?.addEventListener('click', async () => {
    if (!confirm('¿Marcar este proceso como GANADO y crear el pedido en la pestaña Pedidos?')) return;
    try {
      const rate = Number(proc.bcv_rate) || state.exchangeRate;
      const totalBs = round2((Number(proc.offer_base_bs) || 0) * 1.16);
      const amountUsd = rate > 0 ? round2(totalBs / rate) : 0;
      await saveOrder({
        client_name: proc.entity || 'C.V.G VENALUM, C.A.',
        description: `${proc.process_number} — ${proc.title}`,
        invoice_number: proc.petition_number || '',
        status: 'en_proceso',
        currency: 'VES',
        amount_original: totalBs,
        exchange_rate: rate,
        amount_usd: amountUsd,
        order_date: todayISO(),
        notes: `Proceso ganado (${proc.process_type}). ${proc.notes || ''}`.trim()
      });
      await saveProcess({ ...proc, status: 'ganado' });
      closeModal();
      await refreshData();
      showToast('¡Proceso pasado a Pedidos Ganados! 🏆');
      switchTab('orders');
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

// =========================================================
// TAB 2: PEDIDOS
// =========================================================
function renderOrderCardHTML(order, st) {
  const statusInfo = getStatusInfo(order.status);
  const del = computeOrderDeliveryStats(order, state.invoices, state.investments);
  const progressClass = del.pctDelivered >= 100 ? '' : 'partial';

  return `
    <article class="order-card" data-order-id="${order.id}">
      <div class="order-card-top">
        <div style="min-width: 0;">
          <h4 class="order-client">${escapeHTML(order.client_name)}</h4>
          <p class="order-desc">${escapeHTML(order.description)}</p>
        </div>
        <span class="badge ${statusInfo.color}">${statusInfo.label}</span>
      </div>

      <div class="order-meta">
        <span>📅 ${formatDateShort(order.order_date)}</span>
        ${order.invoice_number ? `<span>• Pedido ${escapeHTML(order.invoice_number)}</span>` : ''}
        ${del.linkedInvoices.length > 0 ? `<span>• 🧾 ${del.linkedInvoices.length} ${del.linkedInvoices.length === 1 ? 'factura' : 'facturas'}</span>` : ''}
        ${del.investedUsd > 0 ? `<span>• 📦 Costo: ${formatUSD(del.investedUsd)}</span>` : ''}
      </div>

      <div class="progress-wrap">
        <div class="money-row">
          <span class="money-total">${formatUSD(del.totalUsd)} <small class="text-muted" style="font-weight:500">(${formatVES(del.totalUsd * state.exchangeRate)})</small></span>
          ${
            del.remainingDeliveryUsd > 0.01
              ? `<span class="money-pending">Falta ${formatUSD(del.remainingDeliveryUsd)}</span>`
              : `<span class="money-paid">✓ Entregado 100%</span>`
          }
        </div>
        <div class="progress-track">
          <div class="progress-fill ${progressClass}" style="width: ${del.pctDelivered}%"></div>
        </div>
        <div class="money-row">
          <span class="helper-text">Entregado/Fact.: <strong class="text-emerald">${formatUSD(del.invoicedUsd)}</strong> (${del.pctDelivered}%)</span>
          ${del.investedUsd > 0 ? `<span class="helper-text">Ganancia: <strong class="${del.profitUsd >= 0 ? 'text-emerald' : 'text-rose'}">${formatUSD(del.profitUsd)}</strong></span>` : ''}
        </div>
      </div>
    </article>
  `;
}

function renderOrdersTab() {
  const query = state.orderSearch.trim().toLowerCase();

  const filtered = state.orders
    .map((o) => ({ order: o, st: computeOrderStats(o, state.payments, state.investments) }))
    .filter(({ order, st }) => {
      if (state.orderFilter === 'pendientes' && !['pendiente', 'en_proceso'].includes(order.status)) return false;
      if (state.orderFilter === 'con_deuda' && (st.pendingUsd <= 0.01 || order.status === 'cancelado')) return false;
      if (state.orderFilter === 'pagados' && st.paymentStatus !== 'pagado') return false;
      if (state.orderFilter === 'completados' && order.status !== 'completado') return false;

      if (query) {
        const hay = `${order.client_name} ${order.description} ${order.invoice_number || ''} ${order.notes || ''}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

  const filters = [
    { id: 'todos', label: 'Todos' },
    { id: 'pendientes', label: 'Pendientes' },
    { id: 'con_deuda', label: 'Me deben' },
    { id: 'pagados', label: 'Pagados' },
    { id: 'completados', label: 'Completados' }
  ];

  const listHtml =
    filtered.length > 0
      ? filtered.map(({ order, st }) => renderOrderCardHTML(order, st)).join('')
      : `
      <div class="empty-state">
        <div class="empty-state-icon">🔎</div>
        <h3>No hay pedidos aquí</h3>
        <p>${state.orders.length === 0 ? 'Agrega tu primer pedido ganado para comenzar.' : 'Prueba cambiando el filtro o la búsqueda.'}</p>
        ${state.orders.length === 0 ? `<button class="btn btn-primary btn-sm" id="orders-empty-add">+ Nuevo pedido</button>` : ''}
      </div>
    `;

  mainView.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
      <h2 style="margin:0; font-size:20px;">Mis Pedidos</h2>
      <button class="btn btn-primary btn-sm" id="orders-add-btn">+ Nuevo</button>
    </div>

    <div class="search-bar">
      <input type="search" class="input" id="orders-search-input" placeholder="Buscar cliente, producto o factura..." value="${escapeHTML(state.orderSearch)}" />
    </div>

    <div class="filter-pills">
      ${filters
        .map(
          (f) => `<button class="pill ${state.orderFilter === f.id ? 'active' : ''}" data-filter="${f.id}">${f.label}</button>`
        )
        .join('')}
    </div>

    <div class="list-stack">
      ${listHtml}
    </div>
  `;

  document.getElementById('orders-add-btn')?.addEventListener('click', () => openOrderFormModal());
  document.getElementById('orders-empty-add')?.addEventListener('click', () => openOrderFormModal());

  const searchInput = document.getElementById('orders-search-input');
  searchInput?.addEventListener('input', (e) => {
    state.orderSearch = e.target.value;
    renderOrdersTab();
    const el = document.getElementById('orders-search-input');
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  });

  document.querySelectorAll('.pill[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.orderFilter = btn.dataset.filter;
      renderOrdersTab();
    });
  });

  attachOrderCardListeners();
}

function attachOrderCardListeners() {
  document.querySelectorAll('.order-card[data-order-id]').forEach((card) => {
    card.addEventListener('click', () => {
      openOrderDetailModal(card.dataset.orderId);
    });
  });
}

// =========================================================
// TAB 3: COMPRAS / INVERSIONES
// =========================================================
// =========================================================
// TAB: FACTURAS (PEDIDOS FACTURADOS) Y ABONOS (CONTROL DE COMPROMISO)
// =========================================================
function exportControlCompromisoCSV() {
  const invoices = state.invoices || [];
  const abonos = state.abonos || [];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

  const lines = [];
  lines.push('PEDIDOS FACTURADOS');
  lines.push(
    [
      'N PROCESO',
      'PEDIDO',
      'FINALIDAD',
      'SUBTOTAL BS',
      'TASA BCV',
      'FECHA TASA',
      'MONTO $',
      'FECHA FACTURA',
      'N FACTURA',
      'ENTREGA'
    ].join(',')
  );

  let totalFactUsd = 0;
  for (const inv of invoices) {
    totalFactUsd += Number(inv.amount_usd) || 0;
    lines.push(
      [
        esc(inv.process_number),
        esc(inv.sap_order_number),
        esc(inv.finality),
        esc(formatBsNumber(inv.subtotal_bs)),
        esc(inv.bcv_rate),
        esc(formatDDMMYYYY(inv.bcv_date)),
        esc(Number(inv.amount_usd || 0).toFixed(2)),
        esc(formatDDMMYYYY(inv.invoice_date)),
        esc(inv.invoice_number),
        esc(inv.delivery_type === 'parcial' ? 'Parcial' : 'Total')
      ].join(',')
    );
  }
  lines.push(`TOTAL FACTURADO $,,,,,,${totalFactUsd.toFixed(2)}`);
  lines.push('');
  lines.push('ABONOS');
  lines.push(['FECHA', 'MONTO BS', 'TASA BCV', 'FECHA TASA', 'MONTO $', 'METODO', 'REFERENCIA'].join(','));

  let totalAbUsd = 0;
  for (const ab of abonos) {
    totalAbUsd += Number(ab.amount_usd) || 0;
    lines.push(
      [
        esc(formatDDMMYYYY(ab.payment_date)),
        esc(formatBsNumber(ab.amount_bs)),
        esc(ab.bcv_rate),
        esc(formatDDMMYYYY(ab.bcv_date)),
        esc(Number(ab.amount_usd || 0).toFixed(2)),
        esc(ab.method),
        esc(ab.reference)
      ].join(',')
    );
  }
  lines.push(`TOTAL ABONOS $,,,,${totalAbUsd.toFixed(2)}`);
  lines.push(`SALDO POR COBRAR $,,,,${Math.max(0, totalFactUsd - totalAbUsd).toFixed(2)}`);

  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `R5-Control-Compromiso-${todayISO()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderInvoicesTab() {
  const invoices = state.invoices || [];
  const abonos = state.abonos || [];

  const totalFacturadoUsd = round2(invoices.reduce((s, i) => s + (Number(i.amount_usd) || 0), 0));
  const totalAbonosUsd = round2(abonos.reduce((s, a) => s + (Number(a.amount_usd) || 0), 0));
  const saldoPendienteUsd = round2(Math.max(0, totalFacturadoUsd - totalAbonosUsd));

  const q = state.invoiceSearch.trim().toLowerCase();

  const filteredInvoices = invoices.filter((inv) => {
    if (!q) return true;
    const hay = `${inv.process_number} ${inv.sap_order_number} ${inv.finality} ${inv.invoice_number} ${inv.client_name}`.toLowerCase();
    return hay.includes(q);
  });

  const filteredAbonos = abonos.filter((ab) => {
    if (!q) return true;
    const hay = `${ab.payment_date} ${ab.method} ${ab.reference} ${ab.client_name} ${ab.notes}`.toLowerCase();
    return hay.includes(q);
  });

  const facturasListHtml = filteredInvoices.length
    ? filteredInvoices
        .map(
          (inv) => `
          <div class="order-card" data-invoice-id="${inv.id}">
            <div class="order-card-top">
              <div style="min-width:0;">
                <div class="order-client">
                  Fact. #${escapeHTML(inv.invoice_number || 'S/N')}
                  ${inv.process_number ? ` · ${escapeHTML(inv.process_number)}` : ''}
                </div>
                <div class="order-desc">${escapeHTML(inv.finality)}</div>
              </div>
              <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px; flex-shrink:0;">
                <strong class="money-total" style="font-size:15px;">${formatUSD(inv.amount_usd)}</strong>
                <span class="badge ${inv.delivery_type === 'parcial' ? 'amber' : 'emerald'}">
                  ${inv.delivery_type === 'parcial' ? 'Entrega parcial' : 'Entrega total'}
                </span>
              </div>
            </div>
            <div class="order-meta">
              ${inv.sap_order_number ? `<span>Pedido: <strong>${escapeHTML(inv.sap_order_number)}</strong></span>` : ''}
              <span>Subtotal: Bs. ${formatBsNumber(inv.subtotal_bs)}</span>
              <span>BCV: ${formatBsNumber(inv.bcv_rate)} ${inv.bcv_date ? `(${formatDDMMYYYY(inv.bcv_date)})` : ''}</span>
              ${inv.invoice_date ? `<span>📅 ${formatDDMMYYYY(inv.invoice_date)}</span>` : ''}
            </div>
          </div>
        `
        )
        .join('')
    : `
      <div class="empty-state">
        <div class="empty-state-icon">🧾</div>
        <h3>Sin facturas registradas</h3>
        <p>Agrega tus Pedidos Facturados (con N.º proceso, N.º pedido, subtotal Bs, tasa BCV y N.º factura) para controlar lo que realmente te deben.</p>
        <button class="btn btn-primary btn-sm" id="empty-new-invoice-btn">+ Nueva factura</button>
      </div>
    `;

  const abonosListHtml = filteredAbonos.length
    ? filteredAbonos
        .map(
          (ab) => `
          <div class="order-card" data-abono-id="${ab.id}">
            <div class="order-card-top">
              <div style="min-width:0;">
                <div class="order-client">💵 Abono · ${formatDDMMYYYY(ab.payment_date)}</div>
                <div class="order-desc">Bs. ${formatBsNumber(ab.amount_bs)}</div>
              </div>
              <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px; flex-shrink:0;">
                <strong class="money-paid" style="font-size:16px;">+${formatUSD(ab.amount_usd)}</strong>
                <span class="badge emerald">${escapeHTML(ab.method || 'Transferencia Bs')}</span>
              </div>
            </div>
            <div class="order-meta">
              <span>Tasa BCV: <strong>${formatBsNumber(ab.bcv_rate)}</strong></span>
              ${ab.bcv_date ? `<span>Fecha tasa: ${formatDDMMYYYY(ab.bcv_date)}</span>` : ''}
              ${ab.reference ? `<span>Ref: ${escapeHTML(ab.reference)}</span>` : ''}
            </div>
          </div>
        `
        )
        .join('')
    : `
      <div class="empty-state">
        <div class="empty-state-icon">💵</div>
        <h3>Sin abonos registrados</h3>
        <p>Registra los pagos/abonos que te vaya depositando Venalum (en Bs y con la tasa BCV del día) para descontarlos automáticamente de tu saldo por cobrar.</p>
        <button class="btn btn-emerald btn-sm" id="empty-new-abono-btn">+ Registrar abono</button>
      </div>
    `;

  mainView.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
      <h2 style="margin:0; font-size:20px;">Facturas y Abonos</h2>
      <div style="display:flex; gap:6px;">
        <button class="btn btn-secondary btn-sm" id="export-compromiso-btn" title="Descargar Excel/CSV para enviar">⬇️ Excel</button>
        ${
          state.invoiceSubTab === 'facturas'
            ? `<button class="btn btn-primary btn-sm" id="new-invoice-btn">+ Factura</button>`
            : `<button class="btn btn-emerald btn-sm" id="new-abono-btn">+ Abono</button>`
        }
      </div>
    </div>

    <div class="balance-hero">
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <span style="font-size:12px; font-weight:700; color:#f59e0b; letter-spacing:0.4px; text-transform:uppercase;">Control de Compromiso (USD)</span>
        <span style="font-size:11.5px; color:#94a3b8;">${invoices.length} fact. · ${abonos.length} abonos</span>
      </div>
      <div class="balance-hero-grid">
        <div class="balance-metric">
          <small>Facturado</small>
          <strong>${formatUSD(totalFacturadoUsd)}</strong>
        </div>
        <div class="balance-metric">
          <small>Abonos</small>
          <strong style="color:#34d399;">${formatUSD(totalAbonosUsd)}</strong>
        </div>
        <div class="balance-metric">
          <small>Me deben</small>
          <strong style="color:#fbbf24;">${formatUSD(saldoPendienteUsd)}</strong>
        </div>
      </div>
    </div>

    <div class="ios-segmented">
      <button class="ios-seg-btn ${state.invoiceSubTab === 'facturas' ? 'active' : ''}" data-inv-sub="facturas">
        🧾 Pedidos Facturados (${invoices.length})
      </button>
      <button class="ios-seg-btn ${state.invoiceSubTab === 'abonos' ? 'active' : ''}" data-inv-sub="abonos">
        💵 Abonos (${abonos.length})
      </button>
    </div>

    <div class="search-box">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.3-4.3"></path>
      </svg>
      <input type="search" id="invoice-search-input" placeholder="${
        state.invoiceSubTab === 'facturas'
          ? 'Buscar N.º factura, proceso, pedido o finalidad...'
          : 'Buscar fecha, referencia o método...'
      }" value="${escapeHTML(state.invoiceSearch)}" />
    </div>

    <div class="list-stack">
      ${state.invoiceSubTab === 'facturas' ? facturasListHtml : abonosListHtml}
    </div>
  `;

  document.getElementById('export-compromiso-btn')?.addEventListener('click', () => {
    exportControlCompromisoCSV();
    showToast('Control de Compromiso descargado (.csv para Excel)');
  });

  document.getElementById('new-invoice-btn')?.addEventListener('click', () => openInvoiceFormModal());
  document.getElementById('empty-new-invoice-btn')?.addEventListener('click', () => openInvoiceFormModal());
  document.getElementById('new-abono-btn')?.addEventListener('click', () => openAbonoFormModal());
  document.getElementById('empty-new-abono-btn')?.addEventListener('click', () => openAbonoFormModal());

  document.querySelectorAll('[data-inv-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.invoiceSubTab = btn.dataset.invSub;
      renderInvoicesTab();
    });
  });

  document.getElementById('invoice-search-input')?.addEventListener('input', (e) => {
    state.invoiceSearch = e.target.value;
    renderInvoicesTab();
    const el = document.getElementById('invoice-search-input');
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  });

  document.querySelectorAll('[data-invoice-id]').forEach((card) => {
    card.addEventListener('click', () => {
      const inv = invoices.find((i) => i.id === card.dataset.invoiceId);
      if (inv) openInvoiceFormModal(inv);
    });
  });

  document.querySelectorAll('[data-abono-id]').forEach((card) => {
    card.addEventListener('click', () => {
      const ab = abonos.find((a) => a.id === card.dataset.abonoId);
      if (ab) openAbonoFormModal(ab);
    });
  });
}

function openInvoiceFormModal(existingInv = null, prefillOrder = null) {
  const isEdit = Boolean(existingInv?.id);
  const src = existingInv || {};
  const defaultRate = Number(src.bcv_rate) || Number(prefillOrder?.exchange_rate) || state.exchangeRate;

  // Extraer N.º proceso si viene de un pedido ("CDV1526061 — ADQUISICIÓN...")
  let prefillProc = src.process_number || '';
  let prefillFinality = src.finality || '';
  if (!isEdit && prefillOrder) {
    const desc = String(prefillOrder.description || '');
    const m = desc.match(/^([A-Z]{2,4}[A-Z0-9\-]+)\s*[—\-]\s*(.+)$/);
    if (m) {
      prefillProc = m[1].trim();
      prefillFinality = m[2].trim();
    } else {
      prefillFinality = desc;
    }
  }

  openModal(
    isEdit ? `Editar Factura #${src.invoice_number || ''}` : 'Nueva Factura (Pedido Facturado)',
    `
    <form class="form-stack" id="invoice-form">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">N.º Factura *</label>
          <input type="text" class="input" id="invf-number" required placeholder="Ej: 000020" value="${escapeHTML(src.invoice_number || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">Fecha Factura *</label>
          <input type="date" class="input" id="invf-date" required value="${src.invoice_date ? String(src.invoice_date).split('T')[0] : todayISO()}" />
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">N.º Proceso</label>
          <input type="text" class="input" id="invf-process" placeholder="Ej: CDV1525076" value="${escapeHTML(prefillProc)}" />
        </div>
        <div class="form-group">
          <label class="form-label">N.º Pedido (SAP)</label>
          <input type="text" class="input" id="invf-sap" placeholder="Ej: 4600019073" value="${escapeHTML(src.sap_order_number || prefillOrder?.invoice_number || '')}" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Finalidad / Descripción *</label>
        <input type="text" class="input" id="invf-finality" required placeholder="Ej: ADQUISICIÓN DE MATERIALES DE LIMPIEZA" value="${escapeHTML(prefillFinality)}" />
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Subtotal (Bs.) *</label>
          <input type="text" inputmode="decimal" autocomplete="off" class="input" id="invf-subtotal" required placeholder="Ej: 3.748.466,40" value="${Number(src.subtotal_bs) > 0 ? formatBsNumber(src.subtotal_bs) : ''}" />
        </div>
        <div class="form-group">
          <label class="form-label">Tasa BCV *</label>
          <input type="text" inputmode="decimal" autocomplete="off" class="input" id="invf-rate" required value="${defaultRate > 0 ? formatBsNumber(defaultRate) : ''}" />
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Fecha Tasa BCV</label>
          <input type="date" class="input" id="invf-bcv-date" value="${src.bcv_date ? String(src.bcv_date).split('T')[0] : todayISO()}" />
        </div>
        <div class="form-group">
          <label class="form-label">Tipo de Entrega</label>
          <select class="select" id="invf-delivery">
            <option value="total" ${(src.delivery_type || 'total') === 'total' ? 'selected' : ''}>Entrega Total (100%)</option>
            <option value="parcial" ${src.delivery_type === 'parcial' ? 'selected' : ''}>Entrega Parcial</option>
          </select>
        </div>
      </div>

      <div class="calc-preview-box" id="invf-usd-preview"></div>

      <div class="form-group">
        <label class="form-label">Cliente / Ente</label>
        <input type="text" class="input" id="invf-client" value="${escapeHTML(src.client_name || prefillOrder?.client_name || 'C.V.G VENALUM, C.A.')}" />
      </div>

      <div class="form-group">
        <label class="form-label">Notas</label>
        <textarea class="textarea" id="invf-notes" placeholder="Observaciones, qué falta por entregar si es parcial...">${escapeHTML(src.notes || '')}</textarea>
      </div>

      <div style="display:flex; gap:8px;">
        <button type="submit" class="btn btn-primary btn-full">${isEdit ? 'Guardar cambios' : 'Registrar factura'}</button>
        ${isEdit ? `<button type="button" class="btn btn-danger" id="invf-delete-btn">🗑️</button>` : ''}
      </div>
    </form>
  `
  );

  const subEl = document.getElementById('invf-subtotal');
  const rateEl = document.getElementById('invf-rate');
  const previewEl = document.getElementById('invf-usd-preview');

  function updateUsdPreview() {
    const sub = parseVEInput(subEl.value);
    const rate = parseVEInput(rateEl.value);
    const usd = rate > 0 ? round2(sub / rate) : 0;
    previewEl.innerHTML = `
      <div class="calc-row">
        <strong>Monto en Dólares (SUBTOTAL ÷ BCV)</strong>
        <strong class="text-emerald" style="font-size:17px;">${formatUSD(usd)}</strong>
      </div>
    `;
  }

  attachVEMoneyMask(subEl, updateUsdPreview);
  attachVEMoneyMask(rateEl, updateUsdPreview);
  updateUsdPreview();

  document.getElementById('invf-delete-btn')?.addEventListener('click', async () => {
    if (!confirm(`¿Eliminar la factura #${existingInv.invoice_number || ''}?`)) return;
    try {
      await deleteInvoice(existingInv.id);
      closeModal();
      await refreshData();
      showToast('Factura eliminada');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('invoice-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const sub = parseVEInput(subEl.value);
    const rate = parseVEInput(rateEl.value);
    if (sub <= 0 || rate <= 0) {
      showToast('Ingresa un Subtotal y Tasa BCV mayores a 0', true);
      return;
    }
    const usd = round2(sub / rate);
    try {
      await saveInvoice({
        id: existingInv?.id,
        order_id: existingInv?.order_id || prefillOrder?.id || null,
        invoice_number: document.getElementById('invf-number').value,
        invoice_date: document.getElementById('invf-date').value,
        process_number: document.getElementById('invf-process').value,
        sap_order_number: document.getElementById('invf-sap').value,
        finality: document.getElementById('invf-finality').value,
        subtotal_bs: sub,
        bcv_rate: rate,
        bcv_date: document.getElementById('invf-bcv-date').value || null,
        amount_usd: usd,
        delivery_type: document.getElementById('invf-delivery').value,
        client_name: document.getElementById('invf-client').value,
        notes: document.getElementById('invf-notes').value
      });
      closeModal();
      state.invoiceSubTab = 'facturas';
      await refreshData();
      showToast(isEdit ? 'Factura actualizada' : 'Factura registrada');
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function openAbonoFormModal(existingAbono = null) {
  const isEdit = Boolean(existingAbono?.id);
  const src = existingAbono || {};
  const defaultRate = Number(src.bcv_rate) || state.exchangeRate;

  openModal(
    isEdit ? 'Editar Abono' : 'Registrar Abono Recibido',
    `
    <form class="form-stack" id="abono-form">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Fecha del Abono *</label>
          <input type="date" class="input" id="abf-date" required value="${src.payment_date ? String(src.payment_date).split('T')[0] : todayISO()}" />
        </div>
        <div class="form-group">
          <label class="form-label">Fecha Tasa BCV</label>
          <input type="date" class="input" id="abf-bcv-date" value="${src.bcv_date ? String(src.bcv_date).split('T')[0] : todayISO()}" />
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Monto Recibido (Bs.) *</label>
          <input type="text" inputmode="decimal" autocomplete="off" class="input" id="abf-bs" required placeholder="Ej: 1.500.673,42" value="${Number(src.amount_bs) > 0 ? formatBsNumber(src.amount_bs) : ''}" />
        </div>
        <div class="form-group">
          <label class="form-label">Tasa BCV *</label>
          <input type="text" inputmode="decimal" autocomplete="off" class="input" id="abf-rate" required value="${defaultRate > 0 ? formatBsNumber(defaultRate) : ''}" />
        </div>
      </div>

      <div class="calc-preview-box" id="abf-usd-preview"></div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Método / Banco</label>
          <select class="select" id="abf-method">
            ${PAYMENT_METHODS.map(
              (m) => `<option value="${escapeHTML(m)}" ${(src.method || 'Transferencia Bs') === m ? 'selected' : ''}>${escapeHTML(m)}</option>`
            ).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Referencia</label>
          <input type="text" class="input" id="abf-ref" placeholder="N.º transferencia / banco" value="${escapeHTML(src.reference || '')}" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Cliente / Ente</label>
        <input type="text" class="input" id="abf-client" value="${escapeHTML(src.client_name || 'C.V.G VENALUM, C.A.')}" />
      </div>

      <div class="form-group">
        <label class="form-label">Notas</label>
        <textarea class="textarea" id="abf-notes" placeholder="Observaciones del abono...">${escapeHTML(src.notes || '')}</textarea>
      </div>

      <div style="display:flex; gap:8px;">
        <button type="submit" class="btn btn-emerald btn-full">${isEdit ? 'Guardar cambios' : 'Registrar abono'}</button>
        ${isEdit ? `<button type="button" class="btn btn-danger" id="abf-delete-btn">🗑️</button>` : ''}
      </div>
    </form>
  `
  );

  const bsEl = document.getElementById('abf-bs');
  const rateEl = document.getElementById('abf-rate');
  const previewEl = document.getElementById('abf-usd-preview');

  function updateAbonoPreview() {
    const bs = parseVEInput(bsEl.value);
    const rate = parseVEInput(rateEl.value);
    const usd = rate > 0 ? round2(bs / rate) : 0;
    previewEl.innerHTML = `
      <div class="calc-row">
        <strong>Equivalente en Dólares (Bs ÷ BCV)</strong>
        <strong class="text-emerald" style="font-size:17px;">${formatUSD(usd)}</strong>
      </div>
    `;
  }

  attachVEMoneyMask(bsEl, updateAbonoPreview);
  attachVEMoneyMask(rateEl, updateAbonoPreview);
  updateAbonoPreview();

  document.getElementById('abf-delete-btn')?.addEventListener('click', async () => {
    if (!confirm('¿Eliminar este abono?')) return;
    try {
      await deleteAbono(existingAbono.id);
      closeModal();
      await refreshData();
      showToast('Abono eliminado');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('abono-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const bs = parseVEInput(bsEl.value);
    const rate = parseVEInput(rateEl.value);
    if (bs <= 0 || rate <= 0) {
      showToast('Ingresa un Monto en Bs y Tasa BCV mayores a 0', true);
      return;
    }
    const usd = round2(bs / rate);
    try {
      await saveAbono({
        id: existingAbono?.id,
        payment_date: document.getElementById('abf-date').value,
        bcv_date: document.getElementById('abf-bcv-date').value || null,
        amount_bs: bs,
        bcv_rate: rate,
        amount_usd: usd,
        method: document.getElementById('abf-method').value,
        reference: document.getElementById('abf-ref').value,
        client_name: document.getElementById('abf-client').value,
        notes: document.getElementById('abf-notes').value
      });
      closeModal();
      state.invoiceSubTab = 'abonos';
      await refreshData();
      showToast(isEdit ? 'Abono actualizado' : 'Abono registrado');
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function renderInvestmentsTab() {
  const query = state.investmentSearch.trim().toLowerCase();
  const totalInvestedUsd = round2(state.investments.reduce((s, i) => s + (Number(i.amount_usd) || 0), 0));

  const filtered = state.investments.filter((inv) => {
    if (!query) return true;
    const linkedOrder = state.orders.find((o) => o.id === inv.order_id);
    const hay = `${inv.item_name} ${inv.supplier} ${inv.payment_method} ${inv.payment_detail || ''} ${inv.invoice_number || ''} ${linkedOrder?.client_name || ''}`.toLowerCase();
    return hay.includes(query);
  });

  const listHtml =
    filtered.length > 0
      ? filtered
          .map((inv) => {
            const linkedOrder = state.orders.find((o) => o.id === inv.order_id);
            return `
            <article class="order-card" data-inv-id="${inv.id}">
              <div class="order-card-top">
                <div style="min-width:0;">
                  <h4 class="order-client">${escapeHTML(inv.item_name)}</h4>
                  <p class="order-desc">🏪 ${escapeHTML(inv.supplier || 'Sin proveedor')}</p>
                </div>
                <div style="text-align:right; flex-shrink:0;">
                  <div class="fw-700 text-rose">${formatUSD(inv.amount_usd)}</div>
                  <div class="helper-text">${inv.currency === 'VES' ? formatVES(inv.amount_original) : formatVES(inv.amount_usd * state.exchangeRate)}</div>
                </div>
              </div>

              <div class="order-meta">
                <span>📅 ${formatDateShort(inv.purchase_date)}</span>
                <span>• 💳 ${escapeHTML(inv.payment_method)}${inv.payment_detail ? ` (${escapeHTML(inv.payment_detail)})` : ''}</span>
                ${Number(inv.quantity) > 1 ? `<span>• Cant: ${inv.quantity}</span>` : ''}
                ${inv.invoice_number ? `<span>• 🧾 ${escapeHTML(inv.invoice_number)}</span>` : ''}
              </div>

              ${
                linkedOrder
                  ? `<div><span class="badge indigo">🔗 Pedido: ${escapeHTML(linkedOrder.client_name)}</span></div>`
                  : ''
              }
            </article>
          `;
          })
          .join('')
      : `
      <div class="empty-state">
        <div class="empty-state-icon">🛍️</div>
        <h3>Sin compras registradas</h3>
        <p>Anota aquí cuánto inviertes, dónde lo compraste, cómo lo pagaste y a qué precio.</p>
        <button class="btn btn-primary btn-sm" id="inv-empty-add">+ Registrar compra</button>
      </div>
    `;

  mainView.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
      <h2 style="margin:0; font-size:20px;">Compras e Inversión</h2>
      <button class="btn btn-primary btn-sm" id="inv-add-btn">+ Nueva</button>
    </div>

    <div class="kpi-card rose">
      <span class="kpi-label">Total invertido (${state.investments.length} ${state.investments.length === 1 ? 'compra' : 'compras'})</span>
      <span class="kpi-value">${formatUSD(totalInvestedUsd)}</span>
      <span class="kpi-sub">${formatVES(totalInvestedUsd * state.exchangeRate)} a tasa actual</span>
    </div>

    <div class="search-bar">
      <input type="search" class="input" id="inv-search-input" placeholder="Buscar producto, tienda, método o factura..." value="${escapeHTML(state.investmentSearch)}" />
    </div>

    <div class="list-stack">
      ${listHtml}
    </div>
  `;

  document.getElementById('inv-add-btn')?.addEventListener('click', () => openInvestmentFormModal());
  document.getElementById('inv-empty-add')?.addEventListener('click', () => openInvestmentFormModal());

  const searchInput = document.getElementById('inv-search-input');
  searchInput?.addEventListener('input', (e) => {
    state.investmentSearch = e.target.value;
    renderInvestmentsTab();
    const el = document.getElementById('inv-search-input');
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  });

  document.querySelectorAll('.order-card[data-inv-id]').forEach((card) => {
    card.addEventListener('click', () => {
      const inv = state.investments.find((i) => i.id === card.dataset.invId);
      if (inv) openInvestmentFormModal(inv);
    });
  });
}

// =========================================================
// TAB 4: AJUSTES (NUBE SUPABASE, TASA, RESPALDO)
// =========================================================
function renderSettingsTab() {
  const cfg = getCloudConfig();
  const docsCfg = getDocsConfig();
  const mode = getStorageMode();
  const user = getCurrentUser();
  const isLight = document.body.classList.contains('light-theme');
  const localExists = hasLocalData();

  mainView.innerHTML = `
    <h2 style="margin:0; font-size:20px;">Ajustes y Nube</h2>

    ${
      user
        ? `
      <div class="card" style="display:flex; flex-direction:column; gap:10px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <div>
            <strong>🔒 Sesión protegida</strong>
            <div class="helper-text">${escapeHTML(user.email || 'Usuario autenticado')}</div>
          </div>
          <span class="badge emerald">Activa</span>
        </div>
        <button class="btn btn-danger btn-sm btn-full" id="sb-signout-btn">Cerrar sesión</button>
      </div>
    `
        : ''
    }

    <div class="card" style="display:flex; flex-direction:column; gap:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <strong>📄 Cartas en Google Docs (Apps Script)</strong>
        <span class="badge ${docsCfg.scriptUrl && docsCfg.secret ? 'emerald' : 'slate'}">${docsCfg.scriptUrl && docsCfg.secret ? 'Listo' : 'Pendiente'}</span>
      </div>
      <p class="helper-text" style="margin:0;">
        Conecta el Apps Script de tu Google Drive (<code>google-apps-script/generar_cartas.gs</code>) para crear automáticamente copias editables de tus 8 cartas por cada proceso.
      </p>
      <div class="form-group">
        <label class="form-label">URL de la Aplicación Web (Apps Script)</label>
        <input type="url" class="input" id="gdocs-url" placeholder="https://script.google.com/macros/s/.../exec" value="${escapeHTML(docsCfg.scriptUrl)}" />
      </div>
      <div class="form-group">
        <label class="form-label">Clave Secreta (SECRET_TOKEN)</label>
        <input type="password" class="input" id="gdocs-secret" placeholder="Tu clave secreta del script" value="${escapeHTML(docsCfg.secret)}" />
      </div>
      <button class="btn btn-primary btn-full" id="gdocs-save-btn">Guardar conexión Google Docs</button>
    </div>

    <div class="card" style="display:flex; flex-direction:column; gap:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <strong>☁️ Sincronización en la Nube (Supabase)</strong>
        <span class="badge ${mode === 'cloud' ? 'emerald' : 'amber'}">${mode === 'cloud' ? 'Conectado' : 'Modo Local'}</span>
      </div>
      <p class="helper-text" style="margin:0;">
        Usa tu proyecto de <strong>supabase.com</strong> con autenticación y RLS activo (<code>supabase/secure_rls.sql</code>) para proteger tus datos en todos tus dispositivos.
      </p>

      <div class="form-group">
        <label class="form-label">Supabase Project URL</label>
        <input type="url" class="input" id="sb-url" placeholder="https://tu-proyecto.supabase.co" value="${escapeHTML(cfg.url)}" />
      </div>

      <div class="form-group">
        <label class="form-label">Supabase Anon / Publishable Key</label>
        <input type="password" class="input" id="sb-key" placeholder="sb_publishable_... o eyJ..." value="${escapeHTML(cfg.anonKey)}" />
      </div>

      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button class="btn btn-primary btn-full" id="sb-connect-btn">
          ${mode === 'cloud' ? 'Actualizar conexión Supabase' : 'Conectar a Supabase'}
        </button>
        ${
          mode === 'cloud' && localExists
            ? `<button class="btn btn-indigo btn-full" id="sb-migrate-btn">⬆️ Subir datos locales a Supabase</button>`
            : ''
        }
        ${
          mode === 'cloud'
            ? `<button class="btn btn-danger btn-sm btn-full" id="sb-disconnect-btn">Desconectar dispositivo</button>`
            : ''
        }
      </div>
    </div>

    <div class="card" style="display:flex; flex-direction:column; gap:12px;">
      <strong>💱 Tasa de cambio predeterminada</strong>
      <div class="form-row">
        <input type="number" step="0.01" class="input" id="settings-rate-input" value="${state.exchangeRate}" />
        <button class="btn btn-secondary" id="settings-save-rate-btn">Guardar tasa</button>
      </div>
    </div>

    <div class="card" style="display:flex; justify-content:space-between; align-items:center;">
      <div>
        <strong>🎨 Apariencia</strong>
        <div class="helper-text">Tema actual: ${isLight ? 'Claro' : 'Oscuro'}</div>
      </div>
      <button class="btn btn-secondary btn-sm" id="toggle-theme-btn">Cambiar a ${isLight ? 'Oscuro' : 'Claro'}</button>
    </div>

    <div class="card" style="display:flex; flex-direction:column; gap:10px;">
      <strong>💾 Respaldo manual (JSON)</strong>
      <p class="helper-text" style="margin:0;">Descarga una copia de todos tus pedidos, abonos y compras en un archivo.</p>
      <div class="form-row">
        <button class="btn btn-secondary btn-sm" id="export-json-btn">⬇️ Exportar JSON</button>
        <button class="btn btn-secondary btn-sm" id="import-json-btn">⬆️ Importar JSON</button>
      </div>
      <input type="file" id="import-file-input" accept="application/json" style="display:none;" />
    </div>
  `;

  document.getElementById('sb-signout-btn')?.addEventListener('click', async () => {
    if (!confirm('¿Cerrar sesión en este dispositivo?')) return;
    await signOutSupabase();
    showAuthGate('');
    showToast('Sesión cerrada');
  });

  document.getElementById('gdocs-save-btn')?.addEventListener('click', () => {
    const url = document.getElementById('gdocs-url').value;
    const secret = document.getElementById('gdocs-secret').value;
    saveDocsConfig(url, secret);
    showToast('Conexión de Google Docs guardada');
    renderSettingsTab();
  });

  document.getElementById('sb-connect-btn')?.addEventListener('click', async () => {
    const url = document.getElementById('sb-url').value;
    const key = document.getElementById('sb-key').value;
    const btn = document.getElementById('sb-connect-btn');
    btn.disabled = true;
    btn.textContent = 'Conectando...';
    try {
      const res = await testAndConnectSupabase(url, key);
      if (res?.needsAuth) {
        showAuthGate('');
        showToast('Inicia sesión con tu correo y contraseña');
        return;
      }
      showToast('¡Conectado a Supabase con éxito!');
      await refreshData();
    } catch (err) {
      showToast(err.message, true);
      btn.disabled = false;
      btn.textContent = 'Conectar a Supabase';
    }
  });

  document.getElementById('sb-migrate-btn')?.addEventListener('click', async () => {
    try {
      const res = await migrateLocalToCloud();
      showToast(`Subidos: ${res.migratedOrders} pedidos, ${res.migratedPayments} abonos, ${res.migratedInvestments} compras`);
      await refreshData();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('sb-disconnect-btn')?.addEventListener('click', async () => {
    if (!confirm('¿Cerrar sesión y desconectar Supabase en este dispositivo?')) return;
    await signOutSupabase();
    clearCloudConfig();
    showAuthGate('');
    showToast('Dispositivo desconectado');
  });

  document.getElementById('settings-save-rate-btn')?.addEventListener('click', async () => {
    const val = Number(document.getElementById('settings-rate-input').value);
    if (!val || val <= 0) return showToast('Ingresa una tasa válida', true);
    try {
      state.exchangeRate = await saveExchangeRate(val);
      updateHeader();
      showToast(`Tasa actualizada a ${formatVES(state.exchangeRate)}`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('toggle-theme-btn')?.addEventListener('click', () => {
    const next = document.body.classList.contains('light-theme') ? 'dark' : 'light';
    applyTheme(next);
    renderSettingsTab();
  });

  document.getElementById('export-json-btn')?.addEventListener('click', () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      exchangeRate: state.exchangeRate,
      orders: state.orders,
      payments: state.payments,
      investments: state.investments
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `r5-control-respaldo-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Respaldo descargado');
  });

  const fileInput = document.getElementById('import-file-input');
  document.getElementById('import-json-btn')?.addEventListener('click', () => fileInput.click());
  fileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await importBackupJSON(parsed);
      showToast('Respaldo importado con éxito');
      await refreshData();
    } catch (err) {
      showToast(err.message || 'No se pudo importar el archivo', true);
    }
  });
}

// =========================================================
// MODALS: TASA DEL DÍA
// =========================================================
function openRateModal() {
  openModal(
    'Tasa del día (Bs / USD)',
    `
    <form id="rate-form" style="display:flex; flex-direction:column; gap:14px;">
      <div class="form-group">
        <label class="form-label">¿A cuántos Bolívares está el Dólar hoy?</label>
        <input type="number" step="0.01" min="0.01" class="input" id="modal-rate-input" value="${state.exchangeRate}" required />
        <span class="helper-text">Esta tasa se usará automáticamente al registrar pedidos, abonos o compras en Bs.</span>
      </div>
      <button type="submit" class="btn btn-primary btn-full">Guardar tasa</button>
    </form>
  `
  );

  const input = document.getElementById('modal-rate-input');
  input?.focus();
  input?.select();

  document.getElementById('rate-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = Number(input.value);
    if (!val || val <= 0) return showToast('Tasa inválida', true);
    try {
      state.exchangeRate = await saveExchangeRate(val);
      closeModal();
      render();
      showToast(`Tasa guardada: ${formatVES(state.exchangeRate)}`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

// =========================================================
// MODALS: NUEVO / EDITAR PEDIDO
// =========================================================
function openOrderFormModal(existingOrder = null) {
  const isEdit = Boolean(existingOrder);
  const o = existingOrder || {
    client_name: '',
    client_phone: '',
    description: '',
    invoice_number: '',
    status: 'pendiente',
    currency: 'USD',
    amount_original: '',
    exchange_rate: state.exchangeRate,
    order_date: todayISO(),
    due_date: '',
    notes: ''
  };

  openModal(
    isEdit ? 'Editar pedido' : 'Nuevo pedido ganado',
    `
    <form id="order-form" style="display:flex; flex-direction:column; gap:12px;">
      <div class="form-group">
        <label class="form-label">Cliente *</label>
        <input type="text" class="input" id="of-client" placeholder="Nombre del cliente o empresa" value="${escapeHTML(o.client_name)}" required />
      </div>

      <div class="form-group">
        <label class="form-label">¿Qué pidió? (Descripción) *</label>
        <textarea class="textarea" id="of-desc" placeholder="Detalle del pedido, productos o servicio..." required>${escapeHTML(o.description)}</textarea>
      </div>

      <div class="form-row-3">
        <div class="form-group">
          <label class="form-label">Monto *</label>
          <input type="number" step="0.01" min="0" class="input" id="of-amount" placeholder="0.00" value="${o.amount_original}" required />
        </div>
        <div class="form-group">
          <label class="form-label">Moneda</label>
          <select class="select" id="of-currency">
            <option value="USD" ${o.currency === 'USD' ? 'selected' : ''}>USD ($)</option>
            <option value="VES" ${o.currency === 'VES' ? 'selected' : ''}>Bs (VES)</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Tasa</label>
          <input type="number" step="0.01" min="0.01" class="input" id="of-rate" value="${o.exchange_rate || state.exchangeRate}" />
        </div>
      </div>

      <div class="conversion-preview" id="of-preview">
        <span>Equivalente en USD:</span>
        <strong>$0.00</strong>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Nº Factura / Ref.</label>
          <input type="text" class="input" id="of-invoice" placeholder="Ej. FAC-0014" value="${escapeHTML(o.invoice_number)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Estado</label>
          <select class="select" id="of-status">
            ${ORDER_STATUSES.map(
              (s) => `<option value="${s.value}" ${o.status === s.value ? 'selected' : ''}>${s.label}</option>`
            ).join('')}
          </select>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Fecha pedido</label>
          <input type="date" class="input" id="of-date" value="${o.order_date || todayISO()}" required />
        </div>
        <div class="form-group">
          <label class="form-label">Entrega estimada</label>
          <input type="date" class="input" id="of-due" value="${o.due_date || ''}" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Teléfono / Contacto (opcional)</label>
        <input type="text" class="input" id="of-phone" placeholder="Ej. 0414-0000000" value="${escapeHTML(o.client_phone)}" />
      </div>

      <div class="form-group">
        <label class="form-label">Notas (opcional)</label>
        <textarea class="textarea" id="of-notes" placeholder="Detalles adicionales...">${escapeHTML(o.notes)}</textarea>
      </div>

      <button type="submit" class="btn btn-primary btn-full">${isEdit ? 'Guardar cambios' : 'Guardar pedido'}</button>
    </form>
  `
  );

  const amountEl = document.getElementById('of-amount');
  const currencyEl = document.getElementById('of-currency');
  const rateEl = document.getElementById('of-rate');
  const previewEl = document.getElementById('of-preview');

  function updatePreview() {
    const amt = Number(amountEl.value) || 0;
    const cur = currencyEl.value;
    const rate = Number(rateEl.value) || state.exchangeRate;
    const usd = toUSD(amt, cur, rate);
    if (cur === 'VES') {
      previewEl.innerHTML = `<span>Equivalente en USD:</span><strong>${formatUSD(usd)}</strong>`;
    } else {
      previewEl.innerHTML = `<span>Equivalente en Bs:</span><strong>${formatVES(amt * rate)}</strong>`;
    }
  }

  amountEl.addEventListener('input', updatePreview);
  currencyEl.addEventListener('change', updatePreview);
  rateEl.addEventListener('input', updatePreview);
  updatePreview();

  document.getElementById('order-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const currency = currencyEl.value;
    const amountOriginal = Number(amountEl.value) || 0;
    const rate = Number(rateEl.value) || state.exchangeRate;
    const amountUsd = toUSD(amountOriginal, currency, rate);

    try {
      const saved = await saveOrder({
        id: existingOrder?.id,
        client_name: document.getElementById('of-client').value,
        client_phone: document.getElementById('of-phone').value,
        description: document.getElementById('of-desc').value,
        invoice_number: document.getElementById('of-invoice').value,
        status: document.getElementById('of-status').value,
        currency,
        amount_original: amountOriginal,
        exchange_rate: rate,
        amount_usd: amountUsd,
        order_date: document.getElementById('of-date').value,
        due_date: document.getElementById('of-due').value || null,
        notes: document.getElementById('of-notes').value
      });

      closeModal();
      await refreshData();
      showToast(isEdit ? 'Pedido actualizado' : 'Pedido registrado');
      if (isEdit && saved?.id) openOrderDetailModal(saved.id);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

// =========================================================
// MODAL: DETALLE DEL PEDIDO + ABONOS + COMPRAS VINCULADAS
// =========================================================
function openOrderDetailModal(orderId) {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return;
  state.activeOrderId = orderId;

  const st = computeOrderStats(order, state.payments, state.investments);
  const del = computeOrderDeliveryStats(order, state.invoices, state.investments);

  const linkedInvoicesHtml =
    del.linkedInvoices.length > 0
      ? del.linkedInvoices
          .map(
            (inv) => `
        <div class="sub-item" data-open-linked-inv="${inv.id}" style="cursor:pointer;">
          <div style="min-width:0;">
            <div class="sub-item-title">
              🧾 Factura #${escapeHTML(inv.invoice_number || 'S/N')} · <span class="text-emerald">${formatUSD(inv.amount_usd)}</span>
            </div>
            <div class="sub-item-meta">
              ${inv.delivery_type === 'parcial' ? '🟡 Entrega parcial' : '🟢 Entrega total'} · Bs. ${formatBsNumber(inv.subtotal_bs)} · ${formatDDMMYYYY(inv.invoice_date)}
            </div>
          </div>
        </div>
      `
          )
          .join('')
      : `<div class="helper-text">Aún no has facturado entregas para este pedido.</div>`;

  const paymentsHtml =
    st.orderPayments.length > 0
      ? st.orderPayments
          .map(
            (p) => `
        <div class="sub-item">
          <div style="min-width:0;">
            <div class="sub-item-title text-emerald">
              +${formatUSD(p.amount_usd)}
              ${p.currency === 'VES' ? `<span class="helper-text">(${formatVES(p.amount_original)} @ ${p.exchange_rate})</span>` : ''}
            </div>
            <div class="sub-item-meta">
              💳 <strong>${escapeHTML(p.method)}</strong>${p.source_detail ? ` · ${escapeHTML(p.source_detail)}` : ''}
            </div>
            <div class="sub-item-meta">
              📅 ${formatDateFull(p.payment_date)}${p.notes ? ` · ${escapeHTML(p.notes)}` : ''}
            </div>
          </div>
          <button class="icon-delete" data-del-payment="${p.id}" title="Eliminar abono">🗑</button>
        </div>
      `
          )
          .join('')
      : `<div class="helper-text">Aún no hay abonos registrados para este pedido.</div>`;

  const investmentsHtml =
    st.orderInvestments.length > 0
      ? st.orderInvestments
          .map(
            (inv) => `
        <div class="sub-item">
          <div style="min-width:0;">
            <div class="sub-item-title">${escapeHTML(inv.item_name)}</div>
            <div class="sub-item-meta">
              🏪 ${escapeHTML(inv.supplier || 'Sin tienda')} · 💳 ${escapeHTML(inv.payment_method)}
            </div>
            <div class="sub-item-meta">
              <strong class="text-rose">${formatUSD(inv.amount_usd)}</strong>
              ${inv.currency === 'VES' ? ` (${formatVES(inv.amount_original)})` : ''} · ${formatDateShort(inv.purchase_date)}
            </div>
          </div>
          <button class="icon-delete" data-del-inv="${inv.id}" title="Eliminar compra">🗑</button>
        </div>
      `
          )
          .join('')
      : `<div class="helper-text">Sin compras vinculadas a este pedido.</div>`;

  openModal(
    order.client_name,
    `
    <div style="display:flex; flex-direction:column; gap:14px;">
      <div>
        <div style="font-size:14.5px; color:var(--text);">${escapeHTML(order.description)}</div>
        <div class="order-meta" style="margin-top:6px;">
          <span>📅 ${formatDateFull(order.order_date)}</span>
          ${order.invoice_number ? `<span>• 🧾 Fact. ${escapeHTML(order.invoice_number)}</span>` : ''}
          ${order.client_phone ? `<span>• 📞 ${escapeHTML(order.client_phone)}</span>` : ''}
          ${order.due_date ? `<span>• 🎯 Entrega: ${formatDateShort(order.due_date)}</span>` : ''}
        </div>
        ${order.notes ? `<div class="helper-text" style="margin-top:6px;">📝 ${escapeHTML(order.notes)}</div>` : ''}
      </div>

      <div class="form-group">
        <label class="form-label">Estado del pedido</label>
        <select class="select" id="detail-status-select">
          ${ORDER_STATUSES.map(
            (s) => `<option value="${s.value}" ${order.status === s.value ? 'selected' : ''}>${s.label}</option>`
          ).join('')}
        </select>
      </div>

      <div class="detail-summary-grid">
        <div class="detail-stat">
          <div class="detail-stat-label">Total Pedido</div>
          <div class="detail-stat-val">${formatUSD(del.totalUsd)}</div>
        </div>
        <div class="detail-stat">
          <div class="detail-stat-label">Entregado / Fact.</div>
          <div class="detail-stat-val text-emerald">${formatUSD(del.invoicedUsd)}</div>
        </div>
        <div class="detail-stat">
          <div class="detail-stat-label">Falta entregar</div>
          <div class="detail-stat-val ${del.remainingDeliveryUsd > 0.01 ? 'text-amber' : 'text-emerald'}">${formatUSD(del.remainingDeliveryUsd)}</div>
        </div>
      </div>

      ${
        st.investedUsd > 0
          ? `
        <div class="card" style="padding:10px 12px; display:flex; justify-content:space-between; align-items:center;">
          <span class="helper-text">Costo / Compras: <strong class="text-rose">${formatUSD(st.investedUsd)}</strong></span>
          <span class="helper-text">Ganancia est.: <strong class="${del.profitUsd >= 0 ? 'text-emerald' : 'text-rose'}">${formatUSD(del.profitUsd)}</strong></span>
        </div>
      `
          : ''
      }

      <div class="divider"></div>

      <div>
        <div class="section-header">
          <h4 class="section-title">Entregas facturadas (${del.linkedInvoices.length})</h4>
          <button class="btn btn-primary btn-sm" id="detail-quick-bill">+ Facturar</button>
        </div>
        <div class="list-stack">
          ${linkedInvoicesHtml}
        </div>
      </div>

      <div class="divider"></div>

      <div>
        <div class="section-header">
          <h4 class="section-title">Compras de este pedido (${st.orderInvestments.length})</h4>
          <button class="btn btn-secondary btn-sm" id="detail-add-investment">+ Compra</button>
        </div>
        <div class="list-stack">
          ${investmentsHtml}
        </div>
      </div>

      <div class="divider"></div>

      <button class="btn btn-primary btn-full" id="detail-bill-order">🧾 Facturar este pedido (Total o Parcial)</button>

      <div class="form-row">
        <button class="btn btn-secondary btn-sm" id="detail-edit-order">✏️ Editar pedido</button>
        <button class="btn btn-danger btn-sm" id="detail-delete-order">🗑 Eliminar</button>
      </div>
    </div>
  `
  );

  document.getElementById('detail-status-select')?.addEventListener('change', async (e) => {
    try {
      await saveOrder({ ...order, status: e.target.value });
      await refreshData();
      showToast('Estado actualizado');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('detail-add-payment')?.addEventListener('click', () => {
    openPaymentFormModal(order, st.pendingUsd);
  });

  document.getElementById('detail-add-investment')?.addEventListener('click', () => {
    openInvestmentFormModal(null, order.id);
  });

  document.getElementById('detail-quick-bill')?.addEventListener('click', () => {
    openInvoiceFormModal(null, order);
  });

  document.querySelectorAll('[data-open-linked-inv]').forEach((el) => {
    el.addEventListener('click', () => {
      const inv = (state.invoices || []).find((i) => i.id === el.dataset.openLinkedInv);
      if (inv) openInvoiceFormModal(inv);
    });
  });

  document.getElementById('detail-bill-order')?.addEventListener('click', () => {
    openInvoiceFormModal(null, order);
  });

  document.getElementById('detail-edit-order')?.addEventListener('click', () => {
    openOrderFormModal(order);
  });

  document.getElementById('detail-delete-order')?.addEventListener('click', async () => {
    if (!confirm(`¿Eliminar el pedido de "${order.client_name}" y sus abonos?`)) return;
    try {
      await deleteOrder(order.id);
      closeModal();
      await refreshData();
      showToast('Pedido eliminado');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.querySelectorAll('[data-del-payment]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('¿Eliminar este abono?')) return;
      try {
        await deletePayment(btn.dataset.delPayment);
        await refreshData();
        openOrderDetailModal(order.id);
        showToast('Abono eliminado');
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  document.querySelectorAll('[data-del-inv]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('¿Eliminar esta compra?')) return;
      try {
        await deleteInvestment(btn.dataset.delInv);
        await refreshData();
        openOrderDetailModal(order.id);
        showToast('Compra eliminada');
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

// =========================================================
// MODAL: REGISTRAR ABONO / PAGO
// =========================================================
function openPaymentFormModal(order, suggestedPendingUsd) {
  openModal(
    `Registrar abono · ${order.client_name}`,
    `
    <form id="payment-form" style="display:flex; flex-direction:column; gap:12px;">
      <div class="helper-text">
        Saldo pendiente actual: <strong class="text-amber">${formatUSD(suggestedPendingUsd)}</strong> (${formatVES(suggestedPendingUsd * state.exchangeRate)})
      </div>

      <div class="form-row-3">
        <div class="form-group">
          <label class="form-label">Monto *</label>
          <input type="number" step="0.01" min="0.01" class="input" id="pf-amount" value="${suggestedPendingUsd > 0 ? suggestedPendingUsd : ''}" required />
        </div>
        <div class="form-group">
          <label class="form-label">Moneda</label>
          <select class="select" id="pf-currency">
            <option value="USD">USD ($)</option>
            <option value="VES">Bs (VES)</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Tasa</label>
          <input type="number" step="0.01" min="0.01" class="input" id="pf-rate" value="${state.exchangeRate}" />
        </div>
      </div>

      <div class="conversion-preview" id="pf-preview">
        <span>Abono en USD:</span>
        <strong>${formatUSD(suggestedPendingUsd)}</strong>
      </div>

      <div class="form-group">
        <label class="form-label">¿De dónde / cómo te pagaron? *</label>
        <select class="select" id="pf-method">
          ${PAYMENT_METHODS.map((m) => `<option value="${m}">${m}</option>`).join('')}
        </select>
      </div>

      <div class="form-group">
        <label class="form-label">Banco, cuenta o referencia</label>
        <input type="text" class="input" id="pf-detail" placeholder="Ej. Banesco Ref 4821, Zelle de Carlos..." />
      </div>

      <div class="form-group">
        <label class="form-label">Fecha del pago</label>
        <input type="date" class="input" id="pf-date" value="${todayISO()}" required />
      </div>

      <div class="form-group">
        <label class="form-label">Nota (opcional)</label>
        <input type="text" class="input" id="pf-notes" placeholder="Ej. Primer abono 50%" />
      </div>

      <div class="form-row">
        <button type="button" class="btn btn-secondary" id="pf-back-btn">Volver</button>
        <button type="submit" class="btn btn-primary">Guardar abono</button>
      </div>
    </form>
  `
  );

  const amountEl = document.getElementById('pf-amount');
  const currencyEl = document.getElementById('pf-currency');
  const rateEl = document.getElementById('pf-rate');
  const previewEl = document.getElementById('pf-preview');

  function updatePreview() {
    const amt = Number(amountEl.value) || 0;
    const cur = currencyEl.value;
    const rate = Number(rateEl.value) || state.exchangeRate;
    const usd = toUSD(amt, cur, rate);
    if (cur === 'VES') {
      previewEl.innerHTML = `<span>Abono equivalente en USD:</span><strong>${formatUSD(usd)}</strong>`;
    } else {
      previewEl.innerHTML = `<span>Equivalente en Bs:</span><strong>${formatVES(amt * rate)}</strong>`;
    }
  }

  amountEl.addEventListener('input', updatePreview);
  currencyEl.addEventListener('change', () => {
    if (currencyEl.value === 'VES' && Number(amountEl.value) === suggestedPendingUsd) {
      amountEl.value = round2(suggestedPendingUsd * (Number(rateEl.value) || state.exchangeRate));
    } else if (currencyEl.value === 'USD') {
      const rate = Number(rateEl.value) || state.exchangeRate;
      if (Math.abs(Number(amountEl.value) - round2(suggestedPendingUsd * rate)) < 1) {
        amountEl.value = suggestedPendingUsd;
      }
    }
    updatePreview();
  });
  rateEl.addEventListener('input', updatePreview);
  updatePreview();

  document.getElementById('pf-back-btn')?.addEventListener('click', () => openOrderDetailModal(order.id));

  document.getElementById('payment-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const currency = currencyEl.value;
    const amountOriginal = Number(amountEl.value) || 0;
    const rate = Number(rateEl.value) || state.exchangeRate;
    const amountUsd = toUSD(amountOriginal, currency, rate);

    try {
      await addPayment({
        order_id: order.id,
        currency,
        amount_original: amountOriginal,
        exchange_rate: rate,
        amount_usd: amountUsd,
        method: document.getElementById('pf-method').value,
        source_detail: document.getElementById('pf-detail').value,
        payment_date: document.getElementById('pf-date').value,
        notes: document.getElementById('pf-notes').value
      });

      await refreshData();
      showToast('Abono registrado');
      openOrderDetailModal(order.id);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

// =========================================================
// MODAL: REGISTRAR / EDITAR COMPRA (INVERSIÓN)
// =========================================================
function openInvestmentFormModal(existingInv = null, preselectedOrderId = null) {
  const isEdit = Boolean(existingInv);
  const inv = existingInv || {
    order_id: preselectedOrderId || '',
    item_name: '',
    supplier: '',
    payment_method: 'Pago Móvil',
    payment_detail: '',
    quantity: 1,
    unit_price: '',
    currency: 'USD',
    amount_original: '',
    exchange_rate: state.exchangeRate,
    invoice_number: '',
    purchase_date: todayISO(),
    notes: ''
  };

  const activeOrders = state.orders.filter((o) => o.status !== 'cancelado');

  openModal(
    isEdit ? 'Editar compra / inversión' : 'Registrar compra / inversión',
    `
    <form id="inv-form" style="display:flex; flex-direction:column; gap:12px;">
      <div class="form-group">
        <label class="form-label">¿Qué compraste? *</label>
        <input type="text" class="input" id="if-item" placeholder="Ej. 10 cajas de material, repuestos..." value="${escapeHTML(inv.item_name)}" required />
      </div>

      <div class="form-group">
        <label class="form-label">¿Dónde lo compraste? (Tienda / Proveedor) *</label>
        <input type="text" class="input" id="if-supplier" placeholder="Ej. Distribuidora Central, Mayorista..." value="${escapeHTML(inv.supplier)}" required />
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">¿Cómo lo compraste?</label>
          <select class="select" id="if-method">
            ${PURCHASE_METHODS.map(
              (m) => `<option value="${m}" ${inv.payment_method === m ? 'selected' : ''}>${m}</option>`
            ).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Cuenta / Ref. (opcional)</label>
          <input type="text" class="input" id="if-detail" placeholder="Ej. Mercantil / Efectivo" value="${escapeHTML(inv.payment_detail)}" />
        </div>
      </div>

      <div class="form-row-3">
        <div class="form-group">
          <label class="form-label">Total pagado *</label>
          <input type="number" step="0.01" min="0.01" class="input" id="if-amount" placeholder="0.00" value="${inv.amount_original}" required />
        </div>
        <div class="form-group">
          <label class="form-label">Moneda</label>
          <select class="select" id="if-currency">
            <option value="USD" ${inv.currency === 'USD' ? 'selected' : ''}>USD ($)</option>
            <option value="VES" ${inv.currency === 'VES' ? 'selected' : ''}>Bs (VES)</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Tasa</label>
          <input type="number" step="0.01" min="0.01" class="input" id="if-rate" value="${inv.exchange_rate || state.exchangeRate}" />
        </div>
      </div>

      <div class="conversion-preview" id="if-preview">
        <span>Inversión en USD:</span>
        <strong>$0.00</strong>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Cantidad (opcional)</label>
          <input type="number" step="0.01" min="0.01" class="input" id="if-qty" value="${inv.quantity || 1}" />
        </div>
        <div class="form-group">
          <label class="form-label">Nº Factura / Recibo</label>
          <input type="text" class="input" id="if-invoice" placeholder="Ej. 000412" value="${escapeHTML(inv.invoice_number)}" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Vincular a un pedido (opcional)</label>
        <select class="select" id="if-order">
          <option value="">— Inversión general (sin pedido específico) —</option>
          ${activeOrders
            .map(
              (o) =>
                `<option value="${o.id}" ${inv.order_id === o.id ? 'selected' : ''}>${escapeHTML(o.client_name)} — ${escapeHTML(o.description.slice(0, 32))}</option>`
            )
            .join('')}
        </select>
      </div>

      <div class="form-group">
        <label class="form-label">Fecha de compra</label>
        <input type="date" class="input" id="if-date" value="${inv.purchase_date || todayISO()}" required />
      </div>

      <div class="form-group">
        <label class="form-label">Notas (opcional)</label>
        <textarea class="textarea" id="if-notes" placeholder="Precio unitario, garantía, detalles...">${escapeHTML(inv.notes)}</textarea>
      </div>

      <button type="submit" class="btn btn-primary btn-full">${isEdit ? 'Guardar cambios' : 'Guardar compra'}</button>
      ${isEdit ? `<button type="button" class="btn btn-danger btn-full" id="if-delete-btn">🗑 Eliminar compra</button>` : ''}
    </form>
  `
  );

  const amountEl = document.getElementById('if-amount');
  const currencyEl = document.getElementById('if-currency');
  const rateEl = document.getElementById('if-rate');
  const qtyEl = document.getElementById('if-qty');
  const previewEl = document.getElementById('if-preview');

  function updatePreview() {
    const amt = Number(amountEl.value) || 0;
    const cur = currencyEl.value;
    const rate = Number(rateEl.value) || state.exchangeRate;
    const qty = Number(qtyEl.value) || 1;
    const usd = toUSD(amt, cur, rate);
    const unitUsd = qty > 0 ? round2(usd / qty) : usd;
    const unitHint = qty > 1 ? ` · ${formatUSD(unitUsd)} c/u` : '';
    if (cur === 'VES') {
      previewEl.innerHTML = `<span>Inversión en USD${unitHint}:</span><strong>${formatUSD(usd)}</strong>`;
    } else {
      previewEl.innerHTML = `<span>Equivalente en Bs${unitHint}:</span><strong>${formatVES(amt * rate)}</strong>`;
    }
  }

  amountEl.addEventListener('input', updatePreview);
  currencyEl.addEventListener('change', updatePreview);
  rateEl.addEventListener('input', updatePreview);
  qtyEl.addEventListener('input', updatePreview);
  updatePreview();

  document.getElementById('if-delete-btn')?.addEventListener('click', async () => {
    if (!confirm('¿Eliminar esta compra?')) return;
    try {
      await deleteInvestment(existingInv.id);
      closeModal();
      await refreshData();
      showToast('Compra eliminada');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('inv-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const currency = currencyEl.value;
    const amountOriginal = Number(amountEl.value) || 0;
    const rate = Number(rateEl.value) || state.exchangeRate;
    const amountUsd = toUSD(amountOriginal, currency, rate);
    const qty = Number(qtyEl.value) || 1;
    const unitPrice = qty > 0 ? round2(amountOriginal / qty) : amountOriginal;
    const linkedOrderId = document.getElementById('if-order').value || null;

    try {
      await saveInvestment({
        id: existingInv?.id,
        order_id: linkedOrderId,
        item_name: document.getElementById('if-item').value,
        supplier: document.getElementById('if-supplier').value,
        payment_method: document.getElementById('if-method').value,
        payment_detail: document.getElementById('if-detail').value,
        quantity: qty,
        unit_price: unitPrice,
        currency,
        amount_original: amountOriginal,
        exchange_rate: rate,
        amount_usd: amountUsd,
        invoice_number: document.getElementById('if-invoice').value,
        purchase_date: document.getElementById('if-date').value,
        notes: document.getElementById('if-notes').value
      });

      closeModal();
      await refreshData();
      showToast(isEdit ? 'Compra actualizada' : 'Compra registrada');
      if (preselectedOrderId) openOrderDetailModal(preselectedOrderId);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

// =========================================================
// BOOTSTRAP
// =========================================================
function dismissSplashScreen(bootStartMs) {
  const splash = document.getElementById('splash-screen');
  if (!splash) return;
  const minShowMs = 760;
  const elapsed = Date.now() - bootStartMs;
  const delay = Math.max(0, minShowMs - elapsed);
  setTimeout(() => {
    splash.classList.add('splash-hide');
    setTimeout(() => {
      splash.style.display = 'none';
    }, 400);
  }, delay);
}

async function boot() {
  const bootStart = Date.now();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  const initRes = await initDatabase();
  if (initRes.needsAuth) {
    showAuthGate(initRes.error || '');
    dismissSplashScreen(bootStart);
    return;
  }
  hideAuthGate();
  if (initRes.error) {
    showToast(`Aviso nube: ${initRes.error}`, true);
  }
  await refreshData();
  animateTabTransition(0);
  dismissSplashScreen(bootStart);
}

boot();
