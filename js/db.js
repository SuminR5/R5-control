import { DEFAULT_CLOUD_CONFIG, DEFAULT_EXCHANGE_RATE, STORAGE_KEYS } from './config.js';
import { generateId } from './utils.js';

let supabaseClient = null;
let currentMode = 'local'; // 'local' | 'cloud' | 'locked'
let currentUser = null;

export function getCloudConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CLOUD_CONFIG);
    if (raw) {
      const parsed = JSON.parse(raw);
      const url = (parsed.url || '').trim();
      const anonKey = (parsed.anonKey || '').trim();
      if (url || anonKey) return { url, anonKey };
    }
  } catch {
    // ignore parse error
  }
  return {
    url: (DEFAULT_CLOUD_CONFIG?.url || '').trim(),
    anonKey: (DEFAULT_CLOUD_CONFIG?.anonKey || '').trim()
  };
}

export function saveCloudConfig(url, anonKey) {
  const clean = { url: url.trim().replace(/\/$/, ''), anonKey: anonKey.trim() };
  localStorage.setItem(STORAGE_KEYS.CLOUD_CONFIG, JSON.stringify(clean));
  return clean;
}

export function clearCloudConfig() {
  localStorage.removeItem(STORAGE_KEYS.CLOUD_CONFIG);
  supabaseClient = null;
  currentUser = null;
  currentMode = 'local';
}

export function getStorageMode() {
  return currentMode;
}

export function getCurrentUser() {
  return currentUser;
}

export function getDocsConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DOCS_CONFIG);
    if (!raw) return { scriptUrl: '', secret: '' };
    const parsed = JSON.parse(raw);
    return {
      scriptUrl: (parsed.scriptUrl || '').trim(),
      secret: (parsed.secret || '').trim()
    };
  } catch {
    return { scriptUrl: '', secret: '' };
  }
}

export function saveDocsConfig(scriptUrl, secret) {
  const clean = {
    scriptUrl: (scriptUrl || '').trim(),
    secret: (secret || '').trim()
  };
  localStorage.setItem(STORAGE_KEYS.DOCS_CONFIG, JSON.stringify(clean));
  return clean;
}

export function enterLocalMode() {
  supabaseClient = null;
  currentUser = null;
  currentMode = 'local';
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
        investments: Array.isArray(parsed.investments) ? parsed.investments : [],
        processes: Array.isArray(parsed.processes) ? parsed.processes : [],
        invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
        abonos: Array.isArray(parsed.abonos) ? parsed.abonos : []
      };
    }
  } catch {
    // ignore parse error
  }
  return {
    exchangeRate: DEFAULT_EXCHANGE_RATE,
    orders: [],
    payments: [],
    investments: [],
    processes: [],
    invoices: [],
    abonos: []
  };
}

function writeLocalData(data) {
  localStorage.setItem(STORAGE_KEYS.LOCAL_DATA, JSON.stringify(data));
}

export function hasLocalData() {
  const d = readLocalData();
  return (
    d.orders.length > 0 ||
    d.payments.length > 0 ||
    d.investments.length > 0 ||
    d.processes.length > 0
  );
}

async function loadSupabaseCreateClient() {
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
  return createClient;
}

export async function initDatabase() {
  const cfg = getCloudConfig();
  if (cfg.url && cfg.anonKey) {
    try {
      const createClient = await loadSupabaseCreateClient();
      supabaseClient = createClient(cfg.url, cfg.anonKey);

      const {
        data: { session },
        error: sessionError
      } = await supabaseClient.auth.getSession();

      if (sessionError) {
        console.warn('Supabase session check warning:', sessionError.message);
      }

      if (session?.user) {
        const { error } = await supabaseClient.from('app_settings').select('id').limit(1);
        if (error) {
          console.warn('Supabase table access warning:', error.message);
          currentUser = null;
          currentMode = 'locked';
          return { mode: 'locked', needsAuth: true, user: null, error: error.message };
        }
        currentUser = session.user;
        currentMode = 'cloud';
        return { mode: 'cloud', needsAuth: false, user: session.user, error: null };
      }

      // Supabase configurado pero sin sesión activa -> exigir inicio de sesión
      currentUser = null;
      currentMode = 'locked';
      return { mode: 'locked', needsAuth: true, user: null, error: null };
    } catch (err) {
      console.warn('Supabase load failed:', err);
      supabaseClient = null;
      currentUser = null;
      currentMode = 'locked';
      return {
        mode: 'locked',
        needsAuth: true,
        user: null,
        error: err.message || 'No se pudo conectar a Supabase'
      };
    }
  }

  // Sin configuración de nube aún -> mostrar pantalla de acceso (con opción local)
  supabaseClient = null;
  currentUser = null;
  currentMode = 'locked';
  return { mode: 'locked', needsAuth: true, user: null, error: null };
}

export async function signInWithSupabase(email, password, urlInput, keyInput) {
  const saved = getCloudConfig();
  const cleanUrl = (urlInput || saved.url || '').trim().replace(/\/$/, '');
  const cleanKey = (keyInput || saved.anonKey || '').trim();
  const cleanEmail = (email || '').trim();

  if (!cleanUrl || !cleanKey) {
    throw new Error('Ingresa la URL del proyecto y la Anon/Publishable Key de Supabase.');
  }
  if (!cleanEmail || !password) {
    throw new Error('Ingresa tu correo y contraseña.');
  }

  const createClient = await loadSupabaseCreateClient();
  const client = createClient(cleanUrl, cleanKey);

  const { data, error } = await client.auth.signInWithPassword({
    email: cleanEmail,
    password
  });

  if (error) {
    const msg = error.message || '';
    if (msg.toLowerCase().includes('invalid login credentials')) {
      throw new Error('Correo o contraseña incorrectos.');
    }
    if (msg.toLowerCase().includes('email not confirmed')) {
      throw new Error('Tu usuario aún no está confirmado en Supabase (marca "Auto Confirm User").');
    }
    throw new Error(`Error al iniciar sesión: ${msg}`);
  }

  const { error: tableErr } = await client.from('orders').select('id').limit(1);
  if (tableErr) {
    await client.auth.signOut().catch(() => {});
    throw new Error(
      `Sesión válida, pero sin permiso en las tablas (${tableErr.message}). Ejecuta supabase/secure_rls.sql en Supabase.`
    );
  }

  saveCloudConfig(cleanUrl, cleanKey);
  supabaseClient = client;
  currentUser = data.user;
  currentMode = 'cloud';
  return data.user;
}

export async function signOutSupabase() {
  if (supabaseClient) {
    await supabaseClient.auth.signOut().catch(() => {});
  }
  currentUser = null;
  currentMode = 'locked';
}

export async function testAndConnectSupabase(url, anonKey) {
  const cleanUrl = url.trim().replace(/\/$/, '');
  const cleanKey = anonKey.trim();
  if (!cleanUrl || !cleanKey) {
    throw new Error('Debes ingresar tanto la URL del proyecto como la Anon Key.');
  }

  const createClient = await loadSupabaseCreateClient();
  const testClient = createClient(cleanUrl, cleanKey);
  saveCloudConfig(cleanUrl, cleanKey);
  supabaseClient = testClient;

  const {
    data: { session }
  } = await testClient.auth.getSession();

  if (!session?.user) {
    currentUser = null;
    currentMode = 'locked';
    return { needsAuth: true };
  }

  const { error } = await testClient.from('orders').select('id').limit(1);
  if (error) {
    throw new Error(
      `No se pudo conectar con las tablas de Supabase: ${error.message}. Verifica que ejecutaste supabase/secure_rls.sql.`
    );
  }

  currentUser = session.user;
  currentMode = 'cloud';
  return { needsAuth: false };
}

export async function loadAllData() {
  if (currentMode === 'cloud' && supabaseClient) {
    const [settingsRes, ordersRes, paymentsRes, investmentsRes, processesRes, invoicesRes, abonosRes] =
      await Promise.all([
        supabaseClient.from('app_settings').select('*').eq('id', 'default').maybeSingle(),
        supabaseClient.from('orders').select('*').order('order_date', { ascending: false }).order('created_at', { ascending: false }),
        supabaseClient.from('payments').select('*').order('payment_date', { ascending: false }).order('created_at', { ascending: false }),
        supabaseClient.from('investments').select('*').order('purchase_date', { ascending: false }).order('created_at', { ascending: false }),
        supabaseClient.from('processes').select('*').order('deadline_date', { ascending: true }).order('created_at', { ascending: false }),
        supabaseClient.from('invoices').select('*').order('invoice_date', { ascending: false }).order('created_at', { ascending: false }),
        supabaseClient.from('abonos').select('*').order('payment_date', { ascending: false }).order('created_at', { ascending: false })
      ]);

    if (ordersRes.error) throw new Error(ordersRes.error.message);
    if (paymentsRes.error) throw new Error(paymentsRes.error.message);
    if (investmentsRes.error) throw new Error(investmentsRes.error.message);
    const processes = processesRes.error ? [] : processesRes.data || [];
    const invoices = invoicesRes.error ? [] : invoicesRes.data || [];
    const abonos = abonosRes.error ? [] : abonosRes.data || [];

    return {
      exchangeRate: Number(settingsRes.data?.exchange_rate) || DEFAULT_EXCHANGE_RATE,
      orders: ordersRes.data || [],
      payments: paymentsRes.data || [],
      investments: investmentsRes.data || [],
      processes,
      invoices,
      abonos
    };
  }

  return readLocalData();
}

export async function saveInvoice(invPayload) {
  const now = new Date().toISOString();
  const isEdit = Boolean(invPayload.id);
  const record = {
    id: invPayload.id || generateId(),
    order_id: invPayload.order_id || null,
    process_number: (invPayload.process_number || '').trim(),
    sap_order_number: (invPayload.sap_order_number || '').trim(),
    finality: (invPayload.finality || '').trim(),
    client_name: (invPayload.client_name || 'C.V.G VENALUM, C.A.').trim(),
    subtotal_bs: Number(invPayload.subtotal_bs) || 0,
    bcv_rate: Number(invPayload.bcv_rate) || 1,
    bcv_date: invPayload.bcv_date || null,
    amount_usd: Number(invPayload.amount_usd) || 0,
    invoice_date: invPayload.invoice_date,
    invoice_number: (invPayload.invoice_number || '').trim(),
    delivery_type: invPayload.delivery_type || 'total',
    status: invPayload.status || 'por_cobrar',
    notes: (invPayload.notes || '').trim(),
    updated_at: now
  };

  if (currentMode === 'cloud' && supabaseClient) {
    if (isEdit) {
      const { data, error } = await supabaseClient
        .from('invoices')
        .update(record)
        .eq('id', record.id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    } else {
      record.created_at = now;
      const { data, error } = await supabaseClient
        .from('invoices')
        .insert(record)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    }
  }

  const local = readLocalData();
  if (!Array.isArray(local.invoices)) local.invoices = [];
  if (isEdit) {
    const idx = local.invoices.findIndex((i) => i.id === record.id);
    if (idx >= 0) local.invoices[idx] = { ...local.invoices[idx], ...record };
    else local.invoices.unshift({ ...record, created_at: now });
  } else {
    local.invoices.unshift({ ...record, created_at: now });
  }
  writeLocalData(local);
  return record;
}

export async function deleteInvoice(invoiceId) {
  if (currentMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.from('invoices').delete().eq('id', invoiceId);
    if (error) throw new Error(error.message);
    return;
  }

  const local = readLocalData();
  local.invoices = (local.invoices || []).filter((i) => i.id !== invoiceId);
  writeLocalData(local);
}

export async function saveAbono(abonoPayload) {
  const now = new Date().toISOString();
  const isEdit = Boolean(abonoPayload.id);
  const record = {
    id: abonoPayload.id || generateId(),
    invoice_id: abonoPayload.invoice_id || null,
    client_name: (abonoPayload.client_name || 'C.V.G VENALUM, C.A.').trim(),
    payment_date: abonoPayload.payment_date,
    amount_bs: Number(abonoPayload.amount_bs) || 0,
    bcv_rate: Number(abonoPayload.bcv_rate) || 1,
    bcv_date: abonoPayload.bcv_date || null,
    amount_usd: Number(abonoPayload.amount_usd) || 0,
    method: abonoPayload.method || 'Transferencia Bs',
    reference: (abonoPayload.reference || '').trim(),
    notes: (abonoPayload.notes || '').trim()
  };

  if (currentMode === 'cloud' && supabaseClient) {
    if (isEdit) {
      const { data, error } = await supabaseClient
        .from('abonos')
        .update(record)
        .eq('id', record.id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    } else {
      record.created_at = now;
      const { data, error } = await supabaseClient
        .from('abonos')
        .insert(record)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    }
  }

  const local = readLocalData();
  if (!Array.isArray(local.abonos)) local.abonos = [];
  if (isEdit) {
    const idx = local.abonos.findIndex((a) => a.id === record.id);
    if (idx >= 0) local.abonos[idx] = { ...local.abonos[idx], ...record };
    else local.abonos.unshift({ ...record, created_at: now });
  } else {
    local.abonos.unshift({ ...record, created_at: now });
  }
  writeLocalData(local);
  return record;
}

export async function deleteAbono(abonoId) {
  if (currentMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.from('abonos').delete().eq('id', abonoId);
    if (error) throw new Error(error.message);
    return;
  }

  const local = readLocalData();
  local.abonos = (local.abonos || []).filter((a) => a.id !== abonoId);
  writeLocalData(local);
}

export async function saveProcess(procPayload) {
  const now = new Date().toISOString();
  const isEdit = Boolean(procPayload.id);
  const record = {
    id: procPayload.id || generateId(),
    process_number: (procPayload.process_number || '').trim(),
    petition_number: (procPayload.petition_number || '').trim(),
    process_type: procPayload.process_type || 'Contratación Directa',
    title: (procPayload.title || '').trim(),
    entity: (procPayload.entity || 'C.V.G VENALUM, C.A.').trim(),
    status: procPayload.status || 'por_cotizar',
    deadline_date: procPayload.deadline_date || null,
    presentation_date: procPayload.presentation_date || null,
    bcv_rate: Number(procPayload.bcv_rate) || 0,
    bcv_date: procPayload.bcv_date || null,
    base_budget_bs: Number(procPayload.base_budget_bs) || 0,
    offer_base_bs: Number(procPayload.offer_base_bs) || 0,
    analyst_name: (procPayload.analyst_name || '').trim(),
    analyst_contact: (procPayload.analyst_contact || '').trim(),
    items: Array.isArray(procPayload.items) ? procPayload.items : [],
    google_doc_url: (procPayload.google_doc_url || '').trim(),
    notes: (procPayload.notes || '').trim(),
    updated_at: now
  };

  if (currentMode === 'cloud' && supabaseClient) {
    if (isEdit) {
      const { data, error } = await supabaseClient
        .from('processes')
        .update(record)
        .eq('id', record.id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    } else {
      record.created_at = now;
      const { data, error } = await supabaseClient
        .from('processes')
        .insert(record)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    }
  }

  const local = readLocalData();
  if (!Array.isArray(local.processes)) local.processes = [];
  if (isEdit) {
    const idx = local.processes.findIndex((p) => p.id === record.id);
    if (idx >= 0) {
      local.processes[idx] = { ...local.processes[idx], ...record };
    } else {
      local.processes.unshift({ ...record, created_at: now });
    }
  } else {
    local.processes.unshift({ ...record, created_at: now });
  }
  writeLocalData(local);
  return record;
}

export async function deleteProcess(processId) {
  if (currentMode === 'cloud' && supabaseClient) {
    const { error } = await supabaseClient.from('processes').delete().eq('id', processId);
    if (error) throw new Error(error.message);
    return;
  }

  const local = readLocalData();
  local.processes = (local.processes || []).filter((p) => p.id !== processId);
  writeLocalData(local);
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
