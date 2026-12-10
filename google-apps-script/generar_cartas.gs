/**
 * =====================================================================
 * SUMINISTROS R5, C.A. — Generador automático de las 8 Cartas en Google Docs
 * =====================================================================
 *
 * INSTRUCCIONES (una sola vez en tu cuenta suministrosr5ve@gmail.com):
 *
 * 1. En tu Google Drive, haz una copia de tu documento de las 8 cartas y
 *    reemplaza los datos variables por estas etiquetas exactas:
 *
 *      {{PROCESO}}              -> Ej: CDV1526061
 *      {{PETICION}}             -> Ej: 6201474970
 *      {{TIPO_PROCESO}}         -> Ej: Contratación Directa
 *      {{TIPO_PROCESO_MAYUS}}   -> Ej: CONTRATACIÓN DIRECTA
 *      {{NOMBRE_PROCESO}}       -> Ej: ADQUISICIÓN DE CALIBRADOR
 *      {{ENTE}}                 -> Ej: C.V.G VENALUM, C.A.
 *      {{MONTO_LETRAS}}         -> Ej: NUEVE MILLONES CIENTO VEINTE MIL... CON 00/100
 *      {{MONTO_BS}}             -> Ej: 9.120.870,00
 *      {{MANTENIMIENTO_LETRAS}} -> Ej: CIENTO TREINTA Y SEIS MIL... CON 05/100 (1,5%)
 *      {{MANTENIMIENTO_BS}}     -> Ej: 136.813,05
 *      {{CRS_LETRAS}}           -> Ej: DOSCIENTOS SETENTA Y TRES MIL... CON 10/100 (3%)
 *      {{CRS_BS}}               -> Ej: 273.626,10
 *      {{TASA_BCV}}             -> Ej: 915,75
 *      {{FECHA_TASA}}           -> Ej: 17/11/2026
 *      {{FECHA_LARGA}}          -> Ej: 17 de noviembre de 2026
 *
 * 2. Copia el ID de ese documento plantilla (está en la URL de Google Docs:
 *    https://docs.google.com/document/d/ESTE_ES_EL_ID/edit) y pégalo abajo.
 *
 * 3. Crea una carpeta en Google Drive (ej: "Cartas R5 Generadas"), copia su ID
 *    (https://drive.google.com/drive/folders/ESTE_ES_EL_ID) y pégalo abajo.
 *
 * 4. Inventa una clave secreta en SECRET_TOKEN (ej: "R5-2026-Secreto").
 *
 * 5. Ve a https://script.google.com -> Nuevo proyecto -> pega este código.
 *    Pulsa "Implementar" -> "Nueva implementación" -> Tipo: "Aplicación web":
 *      - Ejecutar como: "Yo (suministrosr5ve@gmail.com)"
 *      - Quién tiene acceso: "Cualquier persona" (protegido por SECRET_TOKEN)
 *    Copia la URL de la aplicación web y pégala en R5 Control -> Ajustes.
 */

const TEMPLATE_DOC_ID = 'PEGA_AQUI_EL_ID_DE_TU_PLANTILLA_GOOGLE_DOCS';
const OUTPUT_FOLDER_ID = 'PEGA_AQUI_EL_ID_DE_TU_CARPETA_EN_DRIVE';
const SECRET_TOKEN = 'CAMBIA_ESTA_CLAVE_SECRETA';

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents || '{}');

    if (!payload.secret || payload.secret !== SECRET_TOKEN) {
      return jsonResponse({ ok: false, error: 'Clave secreta inválida.' });
    }

    if (
      !TEMPLATE_DOC_ID ||
      TEMPLATE_DOC_ID.indexOf('PEGA_AQUI') === 0 ||
      !OUTPUT_FOLDER_ID ||
      OUTPUT_FOLDER_ID.indexOf('PEGA_AQUI') === 0
    ) {
      return jsonResponse({
        ok: false,
        error: 'Configura TEMPLATE_DOC_ID y OUTPUT_FOLDER_ID en tu Apps Script.'
      });
    }

    const templateFile = DriveApp.getFileById(TEMPLATE_DOC_ID);
    const targetFolder = DriveApp.getFolderById(OUTPUT_FOLDER_ID);

    const safeProcess = (payload.PROCESO || 'PROCESO').replace(/[^\w\-]/g, '');
    const safeTitle = (payload.NOMBRE_PROCESO || 'CARTAS').slice(0, 45).trim();
    const docName = 'Cartas ' + safeProcess + ' - ' + safeTitle;

    const copyFile = templateFile.makeCopy(docName, targetFolder);
    const doc = DocumentApp.openById(copyFile.getId());

    const replacements = {
      '{{PROCESO}}': payload.PROCESO || '',
      '{{PETICION}}': payload.PETICION || '',
      '{{TIPO_PROCESO}}': payload.TIPO_PROCESO || 'Contratación Directa',
      '{{TIPO_PROCESO_MAYUS}}': (payload.TIPO_PROCESO || 'CONTRATACIÓN DIRECTA').toUpperCase(),
      '{{NOMBRE_PROCESO}}': payload.NOMBRE_PROCESO || '',
      '{{ENTE}}': payload.ENTE || 'C.V.G VENALUM, C.A.',
      '{{MONTO_LETRAS}}': payload.MONTO_LETRAS || '',
      '{{MONTO_BS}}': payload.MONTO_BS || '',
      '{{MANTENIMIENTO_LETRAS}}': payload.MANTENIMIENTO_LETRAS || '',
      '{{MANTENIMIENTO_BS}}': payload.MANTENIMIENTO_BS || '',
      '{{CRS_LETRAS}}': payload.CRS_LETRAS || '',
      '{{CRS_BS}}': payload.CRS_BS || '',
      '{{TASA_BCV}}': payload.TASA_BCV || '',
      '{{FECHA_TASA}}': payload.FECHA_TASA || '',
      '{{FECHA_LARGA}}': payload.FECHA_LARGA || ''
    };

    const body = doc.getBody();
    const header = doc.getHeader();
    const footer = doc.getFooter();

    Object.keys(replacements).forEach(function (tag) {
      const escapedTag = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const val = String(replacements[tag]);
      body.replaceText(escapedTag, val);
      if (header) header.replaceText(escapedTag, val);
      if (footer) footer.replaceText(escapedTag, val);
    });

    doc.saveAndClose();

    return jsonResponse({
      ok: true,
      docId: copyFile.getId(),
      docName: docName,
      docUrl: copyFile.getUrl()
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  }
}

function doGet() {
  return jsonResponse({ ok: true, service: 'R5 Control Google Docs Generator' });
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
