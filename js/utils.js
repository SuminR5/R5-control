import { ORDER_STATUSES } from './config.js';

export function generateId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatUSD(amount) {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(num);
}

export function formatVES(amount) {
  const num = Number(amount) || 0;
  const formatted = new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(num);
  return `Bs. ${formatted}`;
}

export function formatOriginalAmount(amount, currency) {
  return currency === 'VES' ? formatVES(amount) : formatUSD(amount);
}

export function toUSD(amount, currency, rate) {
  const num = Number(amount) || 0;
  if (currency === 'VES') {
    const r = Number(rate) || 1;
    return r > 0 ? round2(num / r) : 0;
  }
  return round2(num);
}

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function formatDateShort(dateStr) {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('es-VE', { day: '2-digit', month: 'short' });
}

export function formatDateFull(dateStr) {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('es-VE', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function getStatusInfo(statusValue) {
  return ORDER_STATUSES.find((s) => s.value === statusValue) || ORDER_STATUSES[0];
}

export function escapeHTML(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function computeOrderStats(order, payments, investments) {
  const orderPayments = payments.filter((p) => p.order_id === order.id);
  const orderInvestments = investments.filter((i) => i.order_id === order.id);

  const totalUsd = round2(order.amount_usd);
  const paidUsd = round2(orderPayments.reduce((sum, p) => sum + (Number(p.amount_usd) || 0), 0));
  const pendingUsd = round2(Math.max(0, totalUsd - paidUsd));
  const overpaidUsd = round2(Math.max(0, paidUsd - totalUsd));
  const investedUsd = round2(orderInvestments.reduce((sum, i) => sum + (Number(i.amount_usd) || 0), 0));
  const profitUsd = round2(totalUsd - investedUsd);
  const pctPaid = totalUsd > 0 ? Math.min(100, Math.round((paidUsd / totalUsd) * 100)) : 0;

  let paymentStatus = 'sin_abonos';
  let paymentLabel = 'Sin abonos';
  if (totalUsd > 0 && paidUsd >= totalUsd - 0.01) {
    paymentStatus = 'pagado';
    paymentLabel = 'Pagado';
  } else if (paidUsd > 0) {
    paymentStatus = 'abonado';
    paymentLabel = `Abonado ${pctPaid}%`;
  }

  return {
    orderPayments,
    orderInvestments,
    totalUsd,
    paidUsd,
    pendingUsd,
    overpaidUsd,
    investedUsd,
    profitUsd,
    pctPaid,
    paymentStatus,
    paymentLabel
  };
}

export function computeDashboardStats(orders, payments, investments) {
  const activeOrders = orders.filter((o) => o.status !== 'cancelado');
  const activeOrderIds = new Set(activeOrders.map((o) => o.id));

  const totalSalesUsd = round2(activeOrders.reduce((s, o) => s + (Number(o.amount_usd) || 0), 0));

  let totalPaidUsd = 0;
  let totalPendingUsd = 0;
  let pendingOrdersCount = 0;

  for (const order of activeOrders) {
    const st = computeOrderStats(order, payments, investments);
    totalPaidUsd = round2(totalPaidUsd + st.paidUsd);
    totalPendingUsd = round2(totalPendingUsd + st.pendingUsd);
    if (order.status === 'pendiente' || order.status === 'en_proceso' || st.pendingUsd > 0.01) {
      pendingOrdersCount++;
    }
  }

  const totalInvestedUsd = round2(investments.reduce((s, i) => s + (Number(i.amount_usd) || 0), 0));
  const estimatedProfitUsd = round2(totalSalesUsd - totalInvestedUsd);
  const netCashFlowUsd = round2(totalPaidUsd - totalInvestedUsd);

  // Breakdown of payments received by method (de dónde me han pagado)
  const paymentsByMethodMap = new Map();
  for (const p of payments) {
    if (!activeOrderIds.has(p.order_id)) continue;
    const key = p.method || 'Otro';
    const current = paymentsByMethodMap.get(key) || { method: key, usd: 0, count: 0 };
    current.usd = round2(current.usd + (Number(p.amount_usd) || 0));
    current.count += 1;
    paymentsByMethodMap.set(key, current);
  }
  const paymentsByMethod = Array.from(paymentsByMethodMap.values()).sort((a, b) => b.usd - a.usd);

  // Breakdown of investments by supplier
  const investmentsByMethodMap = new Map();
  for (const inv of investments) {
    const key = inv.payment_method || 'Otro';
    const current = investmentsByMethodMap.get(key) || { method: key, usd: 0, count: 0 };
    current.usd = round2(current.usd + (Number(inv.amount_usd) || 0));
    current.count += 1;
    investmentsByMethodMap.set(key, current);
  }
  const investmentsByMethod = Array.from(investmentsByMethodMap.values()).sort((a, b) => b.usd - a.usd);

  return {
    totalOrders: activeOrders.length,
    pendingOrdersCount,
    totalSalesUsd,
    totalPaidUsd,
    totalPendingUsd,
    totalInvestedUsd,
    estimatedProfitUsd,
    netCashFlowUsd,
    paymentsByMethod,
    investmentsByMethod
  };
}
