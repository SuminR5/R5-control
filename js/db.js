import { DEFAULT_EXCHANGE_RATE, STORAGE_KEYS } from './config.js';
import { generateId } from './utils.js';

let supabaseClient = null;
let currentMode = 'local'; // 'local' | 'cloud'

export function getCloudConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CLOUD_CONFIG);
    if (!raw) return { url: '', anonKey: '' };
    const parsed = JSON.parse(raw);
    return {
      url: (parsed.url || '').trim(),
      anonKey: (parsed.anonKey || '').trim()
    };
  } catch {
    return { url: '', anonKey: '' };
  }
}

export function saveCloudConfig(url, anonKey) {
  const clean = { url: url.trim().replace(/\/$/, ''), anonKey: anonKey.trim() };
  localStorage.setItem(STORAGE_KEYS.CLOUD_CONFIG, JSON.stringify(clean));
  return clean;
}

export function clearCloudConfig() {
  localStorage.removeItem(STORAGE_KEYS.CLOUD_CONFIG);
  supabaseClient = null;
  currentMode = 'local';
}

export function getStorageMode() {
  return currentMode;
}

function readLocalData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.LOCAL_DATA);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        exchangeRate: Number(parsed.exchangeRate) || DEFAULT_EXCHANGE_RATE,
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
        payments: Array.isArray(parsed.payments) ? parsed.payments : [],
        investments: Array.isArray(parsed.investments) ? parsed.investments : []
      };
    }
  } catch {
    // ignore parse error
  }
  return {
    exchangeRate: DEFAULT_EXCHANGE_RATE,
    orders: [],
    payments: [],
    investments: []
  };
}

function writeLocalData(data) {
  localStorage.setItem(STORAGE_KEYS.LOCAL_DATA, JSON.stringify(data));
}

export function hasLocalData() {
  const d = readLocalData();
  return d.orders.length > 0 || d.payments.length > 0 || d.investments.length > 0;
}

export async function initDatabase() {
  const cfg = getCloudConfig();
  if (cfg.url && cfg.anonKey) {
    try {
      const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
      supabaseClient = createClient(cfg.url, cfg.anonKey);
      // Quick connectivity check
      const { error } = await supabaseClient.from('app_settings').select('id').limit(1);
      if (error) {
        console.warn('Supabase init warning:', error.message);
        supabaseClient = null;
        currentMode = 'local';
        return { mode: 'local', error: error.message };
      }
      currentMode = 'cloud';
      return { mode: 'cloud', error: null };
    } catch (err) {
      console.warn('Supabase load failed, using local mode:', err);
      supabaseClient = null;
      currentMode = 'local';
      return { mode: 'local', error: err.message || 'No se pudo conectar a Supabase' };
    }
  }
  supabaseClient = null;
  currentMode = 'local';
  return { mode: 'local', error: null };
}

export async function testAndConnectSupabase(url, anonKey) {
  const cleanUrl = url.trim().replace(/\/$/, '');
  const cleanKey = anonKey.trim();
  if (!cleanUrl || !cleanKey) {
    throw new Error('Debes ingresar tanto la URL del proyecto como la Anon Key.');
  }

  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
  const testClient = createClient(cleanUrl, cleanKey);

  const { error } = await testClient.from('orders').select('id').limit(1);
  if (error) {
    throw new Error(
      `No se pudo conectar con las tablas de Supabase: ${error.message}. Verifica que ejecutaste el script supabase/schema.sql.`
    );
  }

  saveCloudConfig(cleanUrl, cleanKey);
  supabaseClient = testClient;
  currentMode = 'cloud';
  return true;
}

export async function loadAllData() {
  if (currentMode === 'cloud' && supabaseClient) {
    const [settingsRes, ordersRes, paymentsRes, investmentsRes] = await Promise.all([
      supabaseClient.from('app_settings').select('*').eq('id', 'default').maybeSingle(),
      supabaseClient.from('orders').select('*').order('order_date', { ascending: false }).order('created_at', { ascending: false }),
      supabaseClient.from('payments').select('*').order('payment_date', { ascending: false }).order('created_at', { ascending: false }),
      supabaseClient.from('investments').select('*').order('purchase_date', { ascending: false }).order('created_at', { ascending: false })
    ]);

    if (ordersRes.error) throw new Error(ordersRes.error.message);
    if (paymentsRes.error) throw new Error(paymentsRes.error.message);
    if (investmentsRes.error) throw new Error(investmentsRes.error.message);

    return {
      exchangeRate: Number(settingsRes.data?.exchange_rate) || DEFAULT_EXCHANGE_RATE,
      orders: ordersRes.data || [],
      payments: paymentsRes.data || [],
      investments: investmentsRes.data || []
    };
  }

  return readLocalData();
}

export async function saveExchangeRate(rate) {
  const numericRate = Number(rate);
  if (!numericRate || numericRate <= 0) throw new Error('La tasa debe ser mayor a 0');

  if (currentMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient
      .from('app_settings')
      .upsert({ id: 'default', exchange_rate: numericRate, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    return numericRate;
  }

  const data = readLocalData();
  data.exchangeRate = numericRate;
  writeLocalData(data);
  return numericRate;
}

export async function saveOrder(orderPayload) {
  const now = new Date().toISOString();
  const isEdit = Boolean(orderPayload.id);
  const record = {
    id: orderPayload.id || generateId(),
    client_name: orderPayload.client_name.trim(),
    client_phone: (orderPayload.client_phone || '').trim(),
    description: orderPayload.description.trim(),
    invoice_number: (orderPayload.invoice_number || '').trim(),
    status: orderPayload.status || 'pendiente',
    currency: orderPayload.currency || 'USD',
    amount_original: Number(orderPayload.amount_original) || 0,
    exchange_rate: Number(orderPayload.exchange_rate) || 1,
    amount_usd: Number(orderPayload.amount_usd) || 0,
    order_date: orderPayload.order_date,
    due_date: orderPayload.due_date || null,
    notes: (orderPayload.notes || '').trim(),
    updated_at: now
  };

  if (currentMode === 'cloud' && supabaseClient) {
    if (isEdit) {
      const { data, error } = await supabaseClient
        .from('orders')
        .update(record)
        .eq('id', record.id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    } else {
      record.created_at = now;
      const { data, error } = await supabaseClient
        .from('orders')
        .insert(record)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    }
  }

  const local = readLocalData();
  if (isEdit) {
    const idx = local.orders.findIndex((o) => o.id === record.id);
    if (idx >= 0) {
      local.orders[idx] = { ...local.orders[idx], ...record };
    } else {
      local.orders.unshift({ ...record, created_at: now });
    }
  } else {
    local.orders.unshift({ ...record, created_at: now });
  }
  writeLocalData(local);
  return record;
}

export async function deleteOrder(orderId) {
  if (currentMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.from('orders').delete().eq('id', orderId);
    if (error) throw new Error(error.message);
    return;
  }

  const local = readLocalData();
  local.orders = local.orders.filter((o) => o.id !== orderId);
  local.payments = local.payments.filter((p) => p.order_id !== orderId);
  local.investments = local.investments.map((i) => (i.order_id === orderId ? { ...i, order_id: null } : i));
  writeLocalData(local);
}

export async function addPayment(paymentPayload) {
  const now = new Date().toISOString();
  const record = {
    id: generateId(),
    order_id: paymentPayload.order_id,
    currency: paymentPayload.currency || 'USD',
    amount_original: Number(paymentPayload.amount_original) || 0,
    exchange_rate: Number(paymentPayload.exchange_rate) || 1,
    amount_usd: Number(paymentPayload.amount_usd) || 0,
    method: paymentPayload.method || 'Pago Móvil',
    source_detail: (paymentPayload.source_detail || '').trim(),
    payment_date: paymentPayload.payment_date,
    notes: (paymentPayload.notes || '').trim(),
    created_at: now
  };

  if (currentMode === 'cloud' && supabaseClient) {
    const { data, error } = await supabaseClient.from('payments').insert(record).select().single();
    if (error) throw new Error(error.message);
    return data;
  }

  const local = readLocalData();
  local.payments.unshift(record);
  writeLocalData(local);
  return record;
}

export async function deletePayment(paymentId) {
  if (currentMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.from('payments').delete().eq('id', paymentId);
    if (error) throw new Error(error.message);
    return;
  }

  const local = readLocalData();
  local.payments = local.payments.filter((p) => p.id !== paymentId);
  writeLocalData(local);
}

export async function saveInvestment(invPayload) {
  const now = new Date().toISOString();
  const isEdit = Boolean(invPayload.id);
  const record = {
    id: invPayload.id || generateId(),
    order_id: invPayload.order_id || null,
    item_name: invPayload.item_name.trim(),
    supplier: (invPayload.supplier || '').trim(),
    payment_method: invPayload.payment_method || 'Pago Móvil',
    payment_detail: (invPayload.payment_detail || '').trim(),
    quantity: Number(invPayload.quantity) || 1,
    unit_price: Number(invPayload.unit_price) || 0,
    currency: invPayload.currency || 'USD',
    amount_original: Number(invPayload.amount_original) || 0,
    exchange_rate: Number(invPayload.exchange_rate) || 1,
    amount_usd: Number(invPayload.amount_usd) || 0,
    invoice_number: (invPayload.invoice_number || '').trim(),
    purchase_date: invPayload.purchase_date,
    notes: (invPayload.notes || '').trim()
  };

  if (currentMode === 'cloud' && supabaseClient) {
    if (isEdit) {
      const { data, error } = await supabaseClient
        .from('investments')
        .update(record)
        .eq('id', record.id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    } else {
      record.created_at = now;
      const { data, error } = await supabaseClient
        .from('investments')
        .insert(record)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    }
  }

  const local = readLocalData();
  if (isEdit) {
    const idx = local.investments.findIndex((i) => i.id === record.id);
    if (idx >= 0) {
      local.investments[idx] = { ...local.investments[idx], ...record };
    } else {
      local.investments.unshift({ ...record, created_at: now });
    }
  } else {
    local.investments.unshift({ ...record, created_at: now });
  }
  writeLocalData(local);
  return record;
}

export async function deleteInvestment(investmentId) {
  if (currentMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.from('investments').delete().eq('id', investmentId);
    if (error) throw new Error(error.message);
    return;
  }

  const local = readLocalData();
  local.investments = local.investments.filter((i) => i.id !== investmentId);
  writeLocalData(local);
}

export async function migrateLocalToCloud() {
  if (currentMode !== 'cloud' || !supabaseClient) {
    throw new Error('Primero conecta tu proyecto de Supabase.');
  }
  const local = readLocalData();
  let migratedOrders = 0;
  let migratedPayments = 0;
  let migratedInvestments = 0;

  if (local.exchangeRate) {
    await supabaseClient.from('app_settings').upsert({
      id: 'default',
      exchange_rate: local.exchangeRate,
      updated_at: new Date().toISOString()
    });
  }

  if (local.orders.length > 0) {
    const { error } = await supabaseClient.from('orders').upsert(local.orders, { onConflict: 'id' });
    if (error) throw new Error(`Error migrando pedidos: ${error.message}`);
    migratedOrders = local.orders.length;
  }

  if (local.payments.length > 0) {
    const { error } = await supabaseClient.from('payments').upsert(local.payments, { onConflict: 'id' });
    if (error) throw new Error(`Error migrando abonos: ${error.message}`);
    migratedPayments = local.payments.length;
  }

  if (local.investments.length > 0) {
    const { error } = await supabaseClient.from('investments').upsert(local.investments, { onConflict: 'id' });
    if (error) throw new Error(`Error migrando compras: ${error.message}`);
    migratedInvestments = local.investments.length;
  }

  return { migratedOrders, migratedPayments, migratedInvestments };
}

export async function importBackupJSON(jsonObj) {
  if (!jsonObj || typeof jsonObj !== 'object') {
    throw new Error('Archivo de respaldo inválido.');
  }
  const orders = Array.isArray(jsonObj.orders) ? jsonObj.orders : [];
  const payments = Array.isArray(jsonObj.payments) ? jsonObj.payments : [];
  const investments = Array.isArray(jsonObj.investments) ? jsonObj.investments : [];
  const exchangeRate = Number(jsonObj.exchangeRate) || DEFAULT_EXCHANGE_RATE;

  if (currentMode === 'cloud' && supabaseClient) {
    await saveExchangeRate(exchangeRate);
    if (orders.length) {
      const { error } = await supabaseClient.from('orders').upsert(orders, { onConflict: 'id' });
      if (error) throw new Error(error.message);
    }
    if (payments.length) {
      const { error } = await supabaseClient.from('payments').upsert(payments, { onConflict: 'id' });
      if (error) throw new Error(error.message);
    }
    if (investments.length) {
      const { error } = await supabaseClient.from('investments').upsert(investments, { onConflict: 'id' });
      if (error) throw new Error(error.message);
    }
    return;
  }

  writeLocalData({ exchangeRate, orders, payments, investments });
}
