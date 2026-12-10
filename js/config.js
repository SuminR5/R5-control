export const ORDER_STATUSES = [
  { value: 'pendiente', label: 'Pendiente', color: 'amber' },
  { value: 'en_proceso', label: 'En proceso', color: 'blue' },
  { value: 'entregado', label: 'Entregado', color: 'indigo' },
  { value: 'completado', label: 'Completado', color: 'emerald' },
  { value: 'cancelado', label: 'Cancelado', color: 'slate' }
];

export const PAYMENT_METHODS = [
  'Pago Móvil',
  'Zelle',
  'Efectivo USD',
  'Efectivo Bs',
  'Binance / USDT',
  'Transferencia Bs',
  'Transferencia USD',
  'Punto de Venta',
  'PayPal',
  'Otro'
];

export const PURCHASE_METHODS = [
  'Pago Móvil',
  'Efectivo USD',
  'Efectivo Bs',
  'Zelle',
  'Binance / USDT',
  'Transferencia Bs',
  'Transferencia USD',
  'Punto de Venta',
  'Crédito / Fiado',
  'Otro'
];

export const PROCESS_TYPES = [
  'Contratación Directa',
  'Concurso Cerrado',
  'Concurso Abierto',
  'Consulta de Precio'
];

export const PROCESS_STATUSES = [
  { value: 'por_cotizar', label: 'Por cotizar', color: 'amber' },
  { value: 'cotizado', label: 'Cotizado', color: 'blue' },
  { value: 'entregado', label: 'Entregado', color: 'indigo' },
  { value: 'ganado', label: 'Ganado', color: 'emerald' },
  { value: 'perdido', label: 'No adjudicado', color: 'rose' },
  { value: 'descartado', label: 'Descartado', color: 'slate' }
];

export const STORAGE_KEYS = {
  LOCAL_DATA: 'r5_local_data_v1',
  CLOUD_CONFIG: 'r5_supabase_config_v1',
  DOCS_CONFIG: 'r5_google_docs_config_v1',
  THEME: 'r5_theme_v2'
};

export const DEFAULT_EXCHANGE_RATE = 60.00;

// Opcional: si deseas que nuevos dispositivos ya traigan precargada la URL y Anon/Publishable Key
// (con RLS estricto y registro desactivado, estas llaves NO dan acceso sin iniciar sesión).
export const DEFAULT_CLOUD_CONFIG = {
  url: '',
  anonKey: ''
};
