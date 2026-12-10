import { round2 } from './utils.js';

// =========================================================
// CONVERSIÓN DE NÚMEROS A LETRAS (ESPAÑOL LEGAL VENEZUELA)
// =========================================================
const UNITS = [
  '',
  'UN',
  'DOS',
  'TRES',
  'CUATRO',
  'CINCO',
  'SEIS',
  'SIETE',
  'OCHO',
  'NUEVE',
  'DIEZ',
  'ONCE',
  'DOCE',
  'TRECE',
  'CATORCE',
  'QUINCE',
  'DIECISÉIS',
  'DIECISIETE',
  'DIECIOCHO',
  'DIECINUEVE',
  'VEINTE',
  'VEINTIÚN',
  'VEINTIDÓS',
  'VEINTITRÉS',
  'VEINTICUATRO',
  'VEINTICINCO',
  'VEINTISÉIS',
  'VEINTISIETE',
  'VEINTIOCHO',
  'VEINTINUEVE'
];

const TENS = [
  '',
  'DIEZ',
  'VEINTE',
  'TREINTA',
  'CUARENTA',
  'CINCUENTA',
  'SESENTA',
  'SETENTA',
  'OCHENTA',
  'NOVENTA'
];

const HUNDREDS = [
  '',
  'CIENTO',
  'DOSCIENTOS',
  'TRESCIENTOS',
  'CUATROCIENTOS',
  'QUINIENTOS',
  'SEISCIENTOS',
  'SETECIENTOS',
  'OCHOCIENTOS',
  'NOVECIENTOS'
];

function convertHundreds(n, isFinalGroup = false) {
  if (n === 0) return '';
  if (n === 100) return 'CIEN';
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const parts = [];
  if (h > 0) parts.push(HUNDREDS[h]);
  if (rem > 0) {
    if (rem < 30) {
      if (rem === 1 && isFinalGroup) parts.push('UNO');
      else if (rem === 21 && isFinalGroup) parts.push('VEINTIUNO');
      else parts.push(UNITS[rem]);
    } else {
      const t = Math.floor(rem / 10);
      const u = rem % 10;
      if (u === 0) {
        parts.push(TENS[t]);
      } else {
        const unitWord = u === 1 && isFinalGroup ? 'UNO' : UNITS[u];
        parts.push(`${TENS[t]} Y ${unitWord}`);
      }
    }
  }
  return parts.join(' ');
}

export function numberToSpanishWords(amount) {
  const num = Number(amount) || 0;
  const abs = Math.abs(num);
  const intPart = Math.floor(abs + 1e-9);
  const cents = Math.round((abs - intPart) * 100);
  const centsStr = String(cents === 100 ? 0 : cents).padStart(2, '0');
  const adjustedInt = cents === 100 ? intPart + 1 : intPart;

  if (adjustedInt === 0) {
    return `CERO CON ${centsStr}/100`;
  }

  const millions = Math.floor(adjustedInt / 1_000_000);
  const thousands = Math.floor((adjustedInt % 1_000_000) / 1_000);
  const remainder = adjustedInt % 1_000;

  const parts = [];

  if (millions > 0) {
    if (millions === 1) {
      parts.push('UN MILLÓN');
    } else {
      parts.push(`${convertHundreds(millions, false)} MILLONES`);
    }
  }

  if (thousands > 0) {
    if (thousands === 1) {
      parts.push('MIL');
    } else {
      parts.push(`${convertHundreds(thousands, false)} MIL`);
    }
  }

  if (remainder > 0) {
    parts.push(convertHundreds(remainder, true));
  }

  return `${parts.join(' ')} CON ${centsStr}/100`;
}

export function formatBsNumber(amount) {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(num);
}

export function parseVEInput(str) {
  if (typeof str === 'number') return Number.isFinite(str) ? str : 0;
  const s = String(str || '').trim();
  if (!s) return 0;
  // Si contiene coma, los puntos son separadores de miles y la coma es decimal
  if (s.includes(',')) {
    const cleaned = s.replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '');
    return Number(cleaned) || 0;
  }
  // Sin coma: si hay múltiples puntos o exactamente 3 dígitos tras el último punto, son miles
  const parts = s.split('.');
  if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
    const cleaned = s.replace(/\./g, '').replace(/[^\d]/g, '');
    return Number(cleaned) || 0;
  }
  const cleaned = s.replace(/[^\d.]/g, '');
  return Number(cleaned) || 0;
}

export function formatVEInputLive(rawValue, prevValue = '') {
  let val = String(rawValue || '');
  if (!val) return '';

  // Si el teclado numérico de iOS/Mac está en inglés y escribe "." al final como decimal,
  // convertir ese punto recién escrito en coma ","
  if (
    !prevValue.includes(',') &&
    val.length === prevValue.length + 1 &&
    val.endsWith('.')
  ) {
    val = val.slice(0, -1) + ',';
  }

  // Limpiar caracteres no permitidos (solo dígitos y primera coma)
  const hasComma = val.includes(',');
  const [rawInt, ...rawDecParts] = val.split(',');
  const digitsInt = rawInt.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  const formattedInt = digitsInt.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  if (hasComma) {
    const decDigits = rawDecParts.join('').replace(/\D/g, '').slice(0, 2);
    return `${formattedInt || '0'},${decDigits}`;
  }

  return formattedInt;
}

export function attachVEMoneyMask(inputEl, onValueChange) {
  if (!inputEl) return;
  let prev = inputEl.value || '';

  inputEl.addEventListener('input', () => {
    const formatted = formatVEInputLive(inputEl.value, prev);
    inputEl.value = formatted;
    prev = formatted;
    if (typeof onValueChange === 'function') {
      onValueChange(parseVEInput(formatted));
    }
  });
}

const MONTHS_ES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre'
];

export function formatSpanishLongDate(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = String(isoDate).split('T')[0].split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dayStr = String(d).padStart(2, '0');
  return `${dayStr} de ${MONTHS_ES[m - 1] || ''} de ${y}`;
}

export function formatDDMMYYYY(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = String(isoDate).split('T')[0].split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

export function computeProcessCalculations(offerBaseBs) {
  const base = round2(Number(offerBaseBs) || 0);
  const iva16 = round2(base * 0.16);
  const totalWithIva = round2(base + iva16);
  const maintenance15 = round2(base * 0.015);
  const crs3 = round2(base * 0.03);

  return {
    base,
    baseFormatted: formatBsNumber(base),
    baseWords: numberToSpanishWords(base),
    iva16,
    iva16Formatted: formatBsNumber(iva16),
    totalWithIva,
    totalWithIvaFormatted: formatBsNumber(totalWithIva),
    maintenance15,
    maintenance15Formatted: formatBsNumber(maintenance15),
    maintenance15Words: numberToSpanishWords(maintenance15),
    crs3,
    crs3Formatted: formatBsNumber(crs3),
    crs3Words: numberToSpanishWords(crs3)
  };
}

export function getDaysUntilDeadline(isoDate) {
  if (!isoDate) return { days: null, label: 'Sin fecha', color: 'slate' };
  const [y, m, d] = String(isoDate).split('T')[0].split('-').map(Number);
  if (!y || !m || !d) return { days: null, label: 'Sin fecha', color: 'slate' };
  const target = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((target - today) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return {
      days: diffDays,
      label: diffDays === -1 ? 'Venció ayer' : `Venció hace ${Math.abs(diffDays)}d`,
      color: 'rose'
    };
  }
  if (diffDays === 0) return { days: 0, label: 'Vence hoy', color: 'rose' };
  if (diffDays === 1) return { days: 1, label: 'Vence mañana', color: 'amber' };
  if (diffDays <= 3) return { days: diffDays, label: `En ${diffDays} días`, color: 'amber' };
  return { days: diffDays, label: `En ${diffDays} días`, color: 'blue' };
}

// =========================================================
// LECTOR LOCAL DE PLIEGOS PDF (CVG VENALUM Y SIMILARES)
// No sube ni guarda el PDF en Supabase; extrae solo el texto
// =========================================================
let pdfjsLibCache = null;

async function getPdfJs() {
  if (pdfjsLibCache) return pdfjsLibCache;
  const pdfjs = await import('https://esm.sh/pdfjs-dist@4.4.168/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc =
    'https://esm.sh/pdfjs-dist@4.4.168/build/pdf.worker.mjs';
  pdfjsLibCache = pdfjs;
  return pdfjs;
}

function ddmmyyyyToISO(str) {
  const m = String(str || '').match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (!m) return '';
  const dd = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const yyyy = m[3];
  return `${yyyy}-${mm}-${dd}`;
}

function parseVEAmount(str) {
  if (!str) return 0;
  // Format: 3.639.085,36 -> 3639085.36
  const cleaned = str.replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '');
  return Number(cleaned) || 0;
}

export async function parseVenalumPDF(file) {
  const pdfjs = await getPdfJs();
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;

  // Solo leemos las primeras 3 páginas (ahí están los datos del proceso, plazo e ítems)
  const pagesToRead = Math.min(pdf.numPages, 3);
  const pageLines = [];

  for (let p = 1; p <= pagesToRead; p++) {
    const page = await pdf.getPage(p);
    const textContent = await page.getTextContent();
    // Agrupar items por coordenada Y aproximada para reconstruir líneas limpias
    const rows = new Map();
    for (const item of textContent.items) {
      if (!item.str || !item.str.trim()) continue;
      const y = Math.round(item.transform[5] / 3) * 3;
      const x = item.transform[4];
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push({ x, str: item.str });
    }
    const sortedYs = Array.from(rows.keys()).sort((a, b) => b - a);
    for (const y of sortedYs) {
      const line = rows
        .get(y)
        .sort((a, b) => a.x - b.x)
        .map((i) => i.str)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (line) pageLines.push(line);
    }
  }

  const fullText = pageLines.join('\n');

  // 1. N.º de Petición de Oferta (ej: 6201474970)
  let petitionNumber = '';
  const petMatch =
    fullText.match(/N[uú]m\.?\s*pet-oferta[^\d]*(\d{8,12})/i) ||
    fullText.match(/\b(620\d{7})\b/);
  if (petMatch) petitionNumber = petMatch[1];

  // 2. N.º de Proceso (ej: CDV1526061, CPV1526051, CCV..., CAV...)
  let processNumber = '';
  const procMatch =
    fullText.match(/PROCESO\s+DE\s+[^:\n]+:\s*N[°º.]?\s*([A-Z0-9\-]{5,20})/i) ||
    fullText.match(/N[°º.]?\s*ref\.?:\s*([A-Z0-9\-]{5,20})/i) ||
    fullText.match(/\b((?:CDV|CPV|CCV|CAV|CD|CP|CC|CA)[A-Z0-9]{4,14})\b/);
  if (procMatch) processNumber = procMatch[1].trim();

  // 3. Tipo de Proceso
  let processType = 'Contratación Directa';
  if (/concurso\s+cerrado/i.test(fullText)) processType = 'Concurso Cerrado';
  else if (/concurso\s+abierto/i.test(fullText)) processType = 'Concurso Abierto';
  else if (/consulta\s+de\s+precio/i.test(fullText)) processType = 'Consulta de Precio';
  else if (/contrataci[oó]n\s+directa/i.test(fullText)) processType = 'Contratación Directa';

  // 4. Nombre / Finalidad del Proceso
  let title = '';
  const titleMatch =
    fullText.match(/finalidad\s+de\s+contratar\s+(?:la|el)?\s*["“]([^"”]+)["”]/i) ||
    fullText.match(/referido\s+al?\s*["“]([^"”]+)["”]/i);
  if (titleMatch) title = titleMatch[1].trim();

  // 5. Fecha límite (Plazo de la oferta / Fecha máxima de recepción)
  let deadlineDate = '';
  const deadlineMatch =
    fullText.match(/Plazo\s+de\s+la\s+oferta[^\d]*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i) ||
    fullText.match(/Fecha\s+m[aá]xima\s+de\s+recepci[oó]n\s+de\s+ofertas[^\d]*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i) ||
    fullText.match(/fecha\s+de\s+cierre[^\d]*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i);
  if (deadlineMatch) deadlineDate = ddmmyyyyToISO(deadlineMatch[1]);

  // 6. Presupuesto Base (si aparece)
  let baseBudgetBs = 0;
  const budgetMatch = fullText.match(/PRESUPUESTO\s+BASE\s*:\s*Bs\.?\s*([\d.,]+)/i);
  if (budgetMatch) baseBudgetBs = parseVEAmount(budgetMatch[1]);

  // 7. Analista y contacto
  let analystName = '';
  const analystMatch =
    fullText.match(/ANALISTA\s*:\s*([A-ZÁÉÍÓÚÑ\s]{3,40})/i) ||
    fullText.match(/Especialista\s+de\s+Compras\s*:\s*([A-ZÁÉÍÓÚÑ\s]{3,40})/i) ||
    fullText.match(/Responsable\s*:\s*([A-ZÁÉÍÓÚÑ\s]{3,35})/i);
  if (analystMatch) analystName = analystMatch[1].split('\n')[0].trim();

  let analystContact = '';
  const emailMatch = fullText.match(/([a-z0-9._%+-]+@venalum\.com\.ve)/i);
  const extMatch = fullText.match(/Ext\.?\s*:?\s*(\d{3,5})/i);
  if (emailMatch) analystContact = emailMatch[1].toLowerCase();
  if (extMatch) analystContact = analystContact ? `${analystContact} (Ext. ${extMatch[1]})` : `Ext. ${extMatch[1]}`;

  // 8. Ítems / Productos (líneas que comienzan con 00010, 00020, etc.)
  const items = [];
  for (let i = 0; i < pageLines.length; i++) {
    const line = pageLines[i];
    const itemMatch = line.match(/^(\d{5})\s+(\d{6,14})\s+(.+?)\s+(\d+(?:[.,]\d+)?)\s+([a-zA-Z\/.%]+)$/);
    if (itemMatch) {
      const item = {
        pos: itemMatch[1],
        material: itemMatch[2],
        description: itemMatch[3].trim(),
        qty: Number(itemMatch[4].replace(',', '.')) || 1,
        unit: itemMatch[5].trim(),
        detail: ''
      };
      // Revisar si la línea siguiente trae especificación técnica adicional
      const nextLine = pageLines[i + 1] || '';
      if (
        nextLine &&
        !/^\d{5}\s+/.test(nextLine) &&
        !/^(BASES DE OFERTA|Proveedor Firma|SU-002|SUMINISTROS R5)/i.test(nextLine)
      ) {
        item.detail = nextLine;
      }
      items.push(item);
    }
  }

  return {
    process_number: processNumber,
    petition_number: petitionNumber,
    process_type: processType,
    title: title || file.name.replace(/\.pdf$/i, ''),
    entity: /venalum/i.test(fullText) ? 'C.V.G VENALUM, C.A.' : '',
    deadline_date: deadlineDate,
    base_budget_bs: baseBudgetBs,
    analyst_name: analystName,
    analyst_contact: analystContact,
    items
  };
}

// =========================================================
// EXPORTACIÓN A CALENDARIO (.ics PARA WIDGET DE iPHONE / GOOGLE)
// =========================================================
export function downloadProcessICS(proc) {
  if (!proc.deadline_date) {
    throw new Error('Este proceso no tiene fecha límite asignada.');
  }
  const cleanDate = String(proc.deadline_date).split('T')[0].replace(/-/g, '');
  // Evento de 8:00 AM a 11:30 AM (horario de recepción de ofertas en Venalum)
  const dtStart = `${cleanDate}T080000`;
  const dtEnd = `${cleanDate}T113000`;
  const uid = `r5-${proc.id || Date.now()}@suministrosr5`;
  const summary = `Entrega oferta ${proc.process_number} — ${proc.title}`;
  const description = [
    `Ente: ${proc.entity || 'C.V.G VENALUM, C.A.'}`,
    `Tipo: ${proc.process_type || ''}`,
    proc.petition_number ? `Petición: ${proc.petition_number}` : '',
    proc.analyst_name ? `Analista: ${proc.analyst_name}` : ''
  ]
    .filter(Boolean)
    .join('\\n');

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Suministros R5//R5 Control//ES',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${summary.replace(/[,;]/g, ' ')}`,
    `DESCRIPTION:${description}`,
    'LOCATION:Edificio de Compras CVG Venalum',
    'BEGIN:VALARM',
    'TRIGGER:-P1D',
    'ACTION:DISPLAY',
    'DESCRIPTION:Mañana vence entrega de oferta R5',
    'END:VALARM',
    'BEGIN:VALARM',
    'TRIGGER:-PT1H',
    'ACTION:DISPLAY',
    'DESCRIPTION:Hoy vence entrega de oferta R5',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `R5-${proc.process_number || 'proceso'}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// =========================================================
// ENLACES DE BÚSQUEDA DE PRODUCTOS (MERCADOLIBRE VE / GOOGLE)
// =========================================================
export function buildMercadoLibreUrl(query) {
  const slug = encodeURIComponent(String(query || '').trim());
  return `https://listado.mercadolibre.com.ve/${slug}`;
}

export function buildGoogleSearchUrl(query) {
  const q = encodeURIComponent(`${String(query || '').trim()} Venezuela precio`);
  return `https://www.google.com/search?q=${q}`;
}

// =========================================================
// GENERADOR DE GOOGLE DOCS VÍA APPS SCRIPT
// =========================================================
export async function generateGoogleDocForProcess(proc, docsConfig) {
  const scriptUrl = (docsConfig?.scriptUrl || '').trim();
  const secret = (docsConfig?.secret || '').trim();

  if (!scriptUrl || !secret) {
    throw new Error(
      'Configura primero tu URL de Google Apps Script y Clave Secreta en Ajustes.'
    );
  }

  const calc = computeProcessCalculations(proc.offer_base_bs);
  const presDate = proc.presentation_date || proc.deadline_date || new Date().toISOString().split('T')[0];
  const bcvDate = proc.bcv_date || presDate;

  const payload = {
    secret,
    PROCESO: proc.process_number || '',
    PETICION: proc.petition_number || '',
    TIPO_PROCESO: proc.process_type || 'Contratación Directa',
    TIPO_PROCESO_MAYUS: (proc.process_type || 'CONTRATACIÓN DIRECTA').toUpperCase(),
    NOMBRE_PROCESO: (proc.title || '').toUpperCase(),
    ENTE: proc.entity || 'C.V.G VENALUM, C.A.',
    MONTO_LETRAS: calc.baseWords,
    MONTO_BS: calc.baseFormatted,
    MANTENIMIENTO_LETRAS: calc.maintenance15Words,
    MANTENIMIENTO_BS: calc.maintenance15Formatted,
    CRS_LETRAS: calc.crs3Words,
    CRS_BS: calc.crs3Formatted,
    TASA_BCV: formatBsNumber(proc.bcv_rate || 0),
    FECHA_TASA: formatDDMMYYYY(bcvDate),
    FECHA_LARGA: formatSpanishLongDate(presDate)
  };

  // text/plain evita preflight CORS en Google Apps Script Web Apps
  const res = await fetch(scriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    throw new Error(`Error del servidor Google Apps Script (${res.status})`);
  }

  const data = await res.json();
  if (!data.ok) {
    throw new Error(data.error || 'No se pudo generar el documento en Google Docs.');
  }

  return data;
}
