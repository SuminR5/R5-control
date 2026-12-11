# R5 Control — Documento Maestro del Proyecto

> **Propósito de este archivo:** Servir como contexto completo y bitácora viva de **R5 Control** (Suministros R5, C.A.). Puedes pegar este archivo completo en cualquier otra IA o nueva conversación para continuar desarrollando sin perder contexto.
>
> **Seguridad:** Este archivo **NO contiene contraseñas, tokens, claves API ni IDs privados** (es seguro mantenerlo en el repositorio público de GitHub).

---

## 1. Resumen del Negocio y Objetivo
**R5 Control** es una PWA privada estilo nativo de iOS para **Suministros R5, C.A.** (Ciudad Guayana, Venezuela) diseñada para gestionar todo el ciclo de licitaciones con entes públicos (principalmente **CVG Venalum**) y el control financiero posterior:

1. **Procesos / Licitaciones**: lectura local de pliegos PDF (formato `SU-002` de Venalum), control de fechas de cierre (con exportación `.ics` al calendario/widget del iPhone), búsqueda rápida de productos en MercadoLibre VE / Google, cálculo automático de montos legales (Base Imponible, 1,5% Mantenimiento, 3% Responsabilidad Social, IVA 16% y conversión a letras en español) y generación automática de las **8 cartas editables en Google Docs** + **exportación a PDF**.
2. **Pedidos Ganados**: control de pedidos ya adjudicados en ejecución, con cruce automático contra Facturas emitidas para saber cuánto se ha entregado (%) y cuánto falta por entregar en `$`, además del costo/ganancia por pedido.
3. **Facturas y Abonos (Control de Compromiso)**: registro de **Pedidos Facturados** (entrega total o parcial, indexados a USD con tasa BCV) y **Abonos** globales recibidos de Venalum, con cálculo real de saldo por cobrar (`Facturado − Abonos`) y exportación a Excel/CSV.
4. **Compras / Inversiones**: registro de compras a proveedores (vinculables a un pedido) y cálculo de ganancia neta y flujo de caja.
5. **Inicio (Dashboard)**: 5 KPIs reales — *Me deben (Facturado)*, *Pedidos por entregar*, *Me han pagado (Abonos)*, *Invertido (Compras)* y *Ganancia estimada total = (Facturado + Por entregar) − Compras*.

---

## 2. Arquitectura y Stack Técnico
- **Frontend**: HTML5, CSS3, JavaScript Vanilla (ES Modules, **sin build step / sin Node**).
- **PWA**: `manifest.json` + Service Worker (`sw.js`, estrategia *network-first* con caché de respaldo).
- **Hosting**: GitHub Pages en `https://suminr5.github.io/R5-control/` (rama `main`, carpeta `/ (root)`).
- **Base de datos y Autenticación**: **Supabase** (PostgreSQL + Supabase Auth email/password + RLS estricto).
  - Cliente cargado vía ESM CDN: `https://esm.sh/@supabase/supabase-js@2`.
- **Lector PDF local**: `https://esm.sh/pdfjs-dist@4.4.168/build/pdf.mjs`.
  - **Importante**: Los PDFs se leen 100% en memoria en el dispositivo del usuario (primeras 3 páginas) y se descartan al instante. **Nunca se guardan archivos PDF en Supabase** para mantener el consumo de base de datos mínimo (~1 KB de texto por proceso).
- **Generación de Cartas en Google Docs**: **Google Apps Script** desplegado como Web App en la cuenta corporativa de Google Drive (`suministrosr5ve@gmail.com`).
  - La app hace `POST` con `Content-Type: text/plain;charset=utf-8` (evita preflight CORS) protegido con `SECRET_TOKEN`.
  - Exportación directa a PDF usando el endpoint nativo de Google Docs: `https://docs.google.com/document/d/<DOC_ID>/export?format=pdf`.

---

## 3. Mapa de Archivos del Repositorio

| Archivo | Responsabilidad |
|---|---|
| `index.html` | Shell PWA, pantalla de Splash animado, Login privado (`#auth-screen`), topbar con botón `↻`, barra de 6 pestañas (bottom nav en iPhone / sidebar vertical colapsable en PC `>= 900px`), pull-to-refresh y modal bottom-sheet. |
| `css/styles.css` | Sistema visual nativo iOS + Desktop full-screen (fondo blanco `#ffffff`, paleta cálida ámbar/esmeralda/índigo acorde al logo R5, sidebar colapsable `260px ↔ 78px`, glassmorphism, animaciones, burbujas rojas de notificación, sin zoom en iOS, inputs `16px`). |
| `js/config.js` | Constantes: estados de pedidos, tipos y estados de procesos, métodos de pago/compra, claves `localStorage` (`STORAGE_KEYS`) y `DEFAULT_CLOUD_CONFIG`. |
| `js/utils.js` | Formateo USD/VES, fechas, cálculo de métricas de dashboard y pedidos, `escapeHTML`, `generateId`. |
| `js/processes.js` | Lógica de licitaciones: conversión de números a letras en español legal venezolano (`numberToSpanishWords`), cálculos automáticos (Base, 1,5%, 3%, IVA 16%), máscara de moneda venezolana en vivo (`.` miles / `,` decimales), lector local de PDFs Venalum (`parseVenalumPDF`), exportador `.ics` para calendario iOS y cliente del Apps Script (`generateGoogleDocForProcess`). |
| `js/db.js` | Capa de datos dual (Supabase Auth + nube / respaldo local), manejo de sesión (`initDatabase`, `signInWithSupabase`, `signOutSupabase`), CRUD de `orders`, `payments`, `investments`, `processes`, `invoices`, `abonos`, `app_settings` y configuración de Google Docs (`getDocsConfig`, `saveDocsConfig`). |
| `js/app.js` | Controlador principal, estado reactivo, vistas de las 6 pestañas (`Inicio`, `Procesos`, `Pedidos`, `Facturas`, `Compras`, `Ajustes`), gestos iOS (*Pull-to-Refresh* y *Swipe*), cruce Pedidos↔Facturas, exportación CSV y modales. |
| `sw.js` | Service Worker de la PWA. **Caché actual: `r5-control-v14`**. |
| `manifest.json` | Configuración PWA (nombre, colores `#ffffff`, íconos PNG 192 y 512). |
| `assets/` | `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` (con fondo blanco para iOS Home Screen) y `logo-transparent.png`, `logo-128.png` (caja 3D R5 recortada con transparencia real, sin marco). |
| `supabase/schema.sql` | Esquema base (`app_settings`, `orders`, `payments`, `investments`) con RLS estricto solo para `authenticated`. |
| `supabase/secure_rls.sql` | Script de endurecimiento: revoca `anon` y restringe todas las tablas a `authenticated`. |
| `supabase/processes_migration.sql` | Migración de la tabla `public.processes` con RLS estricto solo para `authenticated`. |
| `supabase/invoices_abonos_migration.sql` | Migración de las tablas `public.invoices` (Pedidos Facturados) y `public.abonos` (Abonos recibidos) con RLS estricto solo para `authenticated`. |
| `google-apps-script/generar_cartas.gs` | Script de Google Apps Script que duplica la plantilla de las 8 cartas en Drive y reemplaza las 15 etiquetas automáticamente. |

---

## 4. Esquema de Base de Datos (Supabase)

Todas las tablas tienen **RLS habilitado**, **permisos revocados para `anon`**, y política `for all to authenticated using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated')`. En Supabase Dashboard está **desactivado el registro público** (*Allow new users to sign up: OFF*); solo existe 1 usuario autorizado.

1. **`public.app_settings`**: `id ('default')`, `exchange_rate`, `updated_at`.
2. **`public.processes`**: `id`, `process_number`, `petition_number`, `process_type`, `title`, `entity`, `status`, `deadline_date`, `presentation_date`, `bcv_rate`, `bcv_date`, `base_budget_bs`, `offer_base_bs`, `analyst_name`, `analyst_contact`, `items` (`jsonb`), `google_doc_url`, `notes`, `created_at`, `updated_at`.
3. **`public.orders`**: `id`, `client_name`, `client_phone`, `description`, `invoice_number`, `status`, `currency` (`USD`/`VES`), `amount_original`, `exchange_rate`, `amount_usd`, `order_date`, `due_date`, `notes`, `created_at`, `updated_at`.
4. **`public.invoices`**: `id`, `order_id` (FK set null), `process_number`, `sap_order_number`, `finality`, `client_name`, `subtotal_bs`, `bcv_rate`, `bcv_date`, `amount_usd`, `invoice_date`, `invoice_number`, `delivery_type` (`total`/`parcial`), `status` (`por_cobrar`/`pagada`), `notes`, `created_at`, `updated_at`.
5. **`public.abonos`**: `id`, `invoice_id` (FK set null), `client_name`, `payment_date`, `amount_bs`, `bcv_rate`, `bcv_date`, `amount_usd`, `method`, `reference`, `notes`, `created_at`.
6. **`public.payments`**: *(legacy por pedido)* `id`, `order_id` (FK cascade), `currency`, `amount_original`, `exchange_rate`, `amount_usd`, `method`, `source_detail`, `payment_date`, `notes`, `created_at`.
7. **`public.investments`**: `id`, `order_id` (FK set null), `item_name`, `supplier`, `payment_method`, `payment_detail`, `quantity`, `unit_price`, `currency`, `amount_original`, `exchange_rate`, `amount_usd`, `invoice_number`, `purchase_date`, `notes`, `created_at`.

---

## 5. Etiquetas de la Plantilla de Google Docs (8 Cartas)
El Apps Script (`google-apps-script/generar_cartas.gs`) reemplaza estas 15 etiquetas en cuerpo, encabezado y pie de página:

- `{{PROCESO}}`, `{{PETICION}}`, `{{TIPO_PROCESO}}`, `{{TIPO_PROCESO_MAYUS}}`, `{{NOMBRE_PROCESO}}`, `{{ENTE}}`
- `{{MONTO_LETRAS}}`, `{{MONTO_BS}}` *(Carta 1: Base Imponible sin IVA)*
- `{{MANTENIMIENTO_LETRAS}}`, `{{MANTENIMIENTO_BS}}` *(Carta 2: 1,5% de Base Imponible)*
- `{{CRS_LETRAS}}`, `{{CRS_BS}}` *(Carta 3: 3% Compromiso de Responsabilidad Social)*
- `{{TASA_BCV}}`, `{{FECHA_TASA}}`, `{{FECHA_LARGA}}`

---

## 6. Reglas para Futuras Modificaciones (Guía para IAs)
1. **Siempre incrementar `CACHE_NAME` en `sw.js`** (ej. `r5-control-v10` → `r5-control-v11`) cada vez que se modifique HTML, CSS o JS, para que el iPhone/navegador descargue los cambios.
2. **Nunca incluir credenciales reales** (URL/Key de Supabase, tokens de GitHub, `SECRET_TOKEN` o IDs privados de Drive) en el código del repositorio.
3. **Mantener la arquitectura sin build step** (ES Modules nativos compatibles con GitHub Pages).
4. **Conservar el acabado nativo iOS**: fondo blanco `#ffffff` por defecto, `user-scalable=no`, inputs en `16px` (evita auto-zoom de Safari iOS), teclado numérico `inputmode="decimal"` y máscara de moneda venezolana (`.` miles / `,` decimales) en campos de bolívares.
5. **Actualizar la sección de Changelog** abajo tras cada cambio relevante.

---

## 7. Bitácora de Cambios (Changelog)
- **`v1` — Base inicial**: PWA de Pedidos, Abonos, Compras e Inversiones con soporte USD/VES y esquema inicial de Supabase.
- **`v2` — Seguridad real (Supabase Auth + RLS)**: Pantalla de acceso privado (`#auth-screen`), login con correo/contraseña, revocación de `anon` y políticas estrictas `authenticated` (`supabase/secure_rls.sql`). Publicación en GitHub Pages (`SuminR5/R5-control`).
- **`v3` — Branding y fondo blanco**: Integración del logo 3D de la caja R5 (`assets/icon-192.png`, `icon-512.png`, `apple-touch-icon.png`) y cambio de tema predeterminado a fondo blanco limpio (`#ffffff`) con botones en negro R5 (`#111827`).
- **`v4` — Rediseño nativo iOS**: Recorte transparente del logo 3D sin marco (`assets/logo-transparent.png`), animación de apertura (*Launch Splash*), transiciones direccionales entre pestañas, glassmorphism en barras superior/inferior y *grabber* en modales.
- **`v5` — Bloqueo total de zoom en iOS**: `maximum-scale=1.0, user-scalable=no`, `touch-action: manipulation`, `overscroll-behavior-y: none`, fondo `#ffffff` en `html` e inputs a `16px`.
- **`v6` — Módulo `Procesos` + PDF local + Calendario + Google Docs**: Nueva tabla `processes`, lector local de pliegos Venalum con `PDF.js` (sin guardar PDFs en Supabase), exportación `.ics` al calendario del iPhone, enlaces a MercadoLibre VE / Google por producto, cálculo automático de 1,5% / 3% / montos en letras, integración con Google Apps Script y conversión a Pedido Ganado.
- **`v7` — Exportación directa a PDF**: Botón `⬇️ Exportar PDF` junto a `📂 Editar en Docs` usando el exportador nativo de Google Docs.
- **`v8` — Máscara de moneda venezolana en vivo**: Separadores automáticos de miles (`.`) y decimales (`,`) al escribir + teclado numérico nativo (`inputmode="decimal"`) en Base Imponible, Tasa BCV y Presupuesto Base.
- **`v9` — Flujo de estados rápido**: Filtro `Pendientes` (Por cotizar + Cotizado) y botones de cambio de estado en 1 toque (`Por cotizar` · `Cotizado` · `Entregado`) dentro del detalle del proceso.
- **`v10` — Burbujas de notificación iOS**: Eliminado el contador del título `Procesos` y agregadas burbujas rojas estilo iOS (`#ff3b30`) en los filtros `Pendientes` y `Por cotizar`.
- **`v11` — Diseño Desktop pantalla completa + Color cálido R5 + Gestos iOS + Eliminar directo**: Sidebar vertical izquierda en PC (`>= 900px`) con íconos grandes y cuadrículas multi-columna, paleta cálida con botones degradados ámbar/esmeralda/índigo acordes al logo R5, gestos táctiles (*Pull-to-Refresh* y deslizar para volver/cambiar pestaña), botón `↻` de sincronización manual y botón `🗑️` directo en el detalle del proceso.
- **`v12` — Sidebar colapsable en PC**: Botón `‹` para minimizar/desplegar la barra izquierda a solo íconos (`78px`) guardando la preferencia.
- **`v13` — Módulo `Facturas y Abonos` (Control de Compromiso)**: Nuevas tablas `invoices` y `abonos` en Supabase (`supabase/invoices_abonos_migration.sql`) con todas las columnas reales de Venalum (`N PROCESO`, `PEDIDO`, `FINALIDAD`, `SUBTOTAL`, `TASA BCV`, `FECHA TASA`, `MONTO $`, `FECHA FACTURA`, `N FACTURA`, entrega Total/Parcial + Abonos globales), Dashboard corregido para que "Me deben" solo cuente lo facturado menos abonos, botón `🧾 Facturar este pedido` desde Pedidos y exportación a Excel/CSV.
- **`v14` — Cruce automático Pedidos ↔ Facturas + KPI `Pedidos por entregar` + Ganancia total real**: Cada Pedido Ganado calcula automáticamente cuánto se ha entregado/facturado (%) y cuánto falta por entregar; Dashboard agrega la casilla `Pedidos por entregar ($)` y calcula `Ganancia estimada total = (Facturado + Por entregar) − Compras`.

---

## 8. Próximas Ideas / Roadmap Pendiente
- [ ] **Bóveda de Solvencias** (IVSS, INCES, BANAVIH, RNC, MINTRAP) con fechas de vencimiento y alertas preventivas antes de entregar ofertas.
- [ ] **Rótulo del Sobre** para CVG Venalum listo para imprimir (N.º Proceso, Petición, Analista, Fecha cierre, Proveedor).
- [ ] **Cotizador formal integrado** (cálculo de costos, margen por ítem, presupuesto formal en PDF / Google Sheets).
- [ ] **Tasa BCV automática** (botón de consulta rápida).
- [ ] **Asistente IA opcional** (vía Supabase Edge Function) para analizar pliegos escaneados o especificaciones técnicas complejas.
