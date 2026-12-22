// © 2026 Martín Viera. Todos los derechos reservados.

// Configuración en caliente del servidor MV.
// Permite que el profesional cargue su propia API key de Claude y sus datos
// desde el panel de administración, sin editar archivos ni reiniciar el
// servidor. Persiste en data/config.json (no se versiona: es privado).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { overridesActivos, paisDemoActivo } from './contextoCuenta.js';

const here = dirname(fileURLToPath(import.meta.url));
// MV_DATOS_DIR permite aislar los datos (lo usan los tests que levantan un
// servidor real, para no pisar el data/ compartido del repo).
const FILE = join(process.env.MV_DATOS_DIR || (process.env.VERCEL ? '/tmp/mvdata' : join(here, '../../data')), 'config.json');

// Claves de configuración y su variable de entorno equivalente (para defaults).
const ENV = {
  // Proveedor de IA elegido por el profesional: 'claude' | 'openai' | 'gemini'
  // (default claude). Cada uno con SU propia API key acá abajo — el agente
  // funciona igual con cualquiera (ver src/ai/llm.js).
  proveedorIA: 'PROVEEDOR_IA',
  anthropicApiKey: 'ANTHROPIC_API_KEY',
  openaiApiKey: 'OPENAI_API_KEY',   // ChatGPT (OpenAI)
  geminiApiKey: 'GEMINI_API_KEY',   // Gemini (Google)
  grokApiKey: 'GROK_API_KEY',       // Grok (xAI)
  // GitHub Models (lo usable de "Copilot": token de GitHub, protocolo OpenAI)
  copilotApiKey: 'COPILOT_API_KEY',
  // Comodín para cualquier proveedor con API compatible con OpenAI (DeepSeek,
  // Groq, Mistral, OpenRouter, un Ollama local…): su clave y su URL base.
  compatibleApiKey: 'COMPATIBLE_API_KEY',
  compatibleBaseUrl: 'COMPATIBLE_BASE_URL',
  // Modelo elegido por el profesional para cada proveedor. Vacío = el default
  // del código. Es lo que le permite bajar el gasto por token sin redeployar:
  // entre el modelo más caro y el más barato de un mismo proveedor hay 10× o
  // más de diferencia, y para cotizar y agendar suele alcanzar el barato.
  modeloClaude: 'MODELO_CLAUDE',
  modeloOpenai: 'MODELO_OPENAI',
  modeloGemini: 'MODELO_GEMINI',
  modeloGrok: 'MODELO_GROK',
  modeloCopilot: 'MODELO_COPILOT',
  modeloCompatible: 'MODELO_COMPATIBLE',
  // Último listado de modelos que devolvió cada proveedor (JSON), para que el
  // desplegable del panel tenga opciones sin salir a internet en cada carga.
  modelosDisponibles: 'MODELOS_DISPONIBLES',
  nombreProfesional: 'NOMBRE_PROFESIONAL', // a quién representa el agente (ej: "Juan Pérez")
  oficioProfesional: 'OFICIO_PROFESIONAL', // clave de src/data/oficios.json (ej: "electricista")
  pais: 'PAIS',                            // clave de src/data/paises.js (ej: "uy", "ar", "mx")
  moneda: 'MONEDA',                        // '' = moneda local del país | 'USD' = facturar en dólares
  // Profesiones/oficios creados por el usuario (JSON con el mismo formato de
  // oficios.json) — se fusionan con el catálogo base: cualquier profesional
  // (médico, abogado, taller, etc.) puede armar el suyo desde /config.html.
  oficiosCustom: 'OFICIOS_CUSTOM',
  // '0' = el chatbot da el precio directo. Cualquier otro valor (default): la
  // cotización es un SUGERIDO y el chatbot no le dice montos al cliente hasta
  // que el profesional la apruebe (o ajuste) desde el Panel.
  aprobarCotizaciones: 'APROBAR_COTIZACIONES',
  agenciaNombre: 'AGENCIA_NOMBRE',         // nombre comercial mostrado en fichas/exportaciones
  agenciaTelefono: 'AGENCIA_TELEFONO',
  sitioUrl: 'SITIO_URL',                   // dominio público del deploy (para back_urls de MercadoPago, ej. https://www.mvbusinesscalendar.com)
  logoUrl: 'LOGO_URL',            // logo del profesional (URL o data-URI) para fichas/exportaciones
  horarioInicio: 'HORARIO_INICIO',       // HH:MM inicio de la jornada laboral
  horarioFin: 'HORARIO_FIN',             // HH:MM fin de la jornada laboral
  almuerzoInicio: 'ALMUERZO_INICIO',
  almuerzoFin: 'ALMUERZO_FIN',
  diasLibres: 'DIAS_LIBRES',             // ej: "0,6" (domingo y sábado), 0=domingo
  // Equipo de profesionales de la cuenta (JSON: [{id,nombre,oficio,horarioInicio,
  // horarioFin,almuerzoInicio,almuerzoFin,diasLibres}]) — para estudios con más
  // de un trabajador (ej. 3 electricistas), cada uno con su propia agenda.
  // Vacío = un solo profesional implícito armado con los campos sueltos de arriba.
  profesionales: 'PROFESIONALES',
  whatsappToken: 'WHATSAPP_TOKEN',
  whatsappPhoneId: 'WHATSAPP_PHONE_ID',
  whatsappVerifyToken: 'WHATSAPP_VERIFY_TOKEN',
  // App Secret de la app de Meta: firma cada webhook entrante (X-Hub-Signature-256).
  // Sin él, el webhook queda abierto y cualquiera puede simular mensajes de tus
  // clientes. Meta → Configuración de la app → Básica → Clave secreta.
  whatsappAppSecret: 'WHATSAPP_APP_SECRET',
  twilioAccountSid: 'TWILIO_ACCOUNT_SID',
  twilioAuthToken: 'TWILIO_AUTH_TOKEN',
  // Número de teléfono (E.164) que atiende el ChatVoice. En el modo SaaS,
  // cada cuenta guarda el suyo y el webhook de voz rutea la llamada entrante
  // a la cuenta dueña del número marcado (se completa solo al comprar un
  // número desde /config.html con la sesión de la cuenta iniciada).
  // Dos nombres a propósito: el manual de puesta en producción (el que se
  // sigue a mano al configurar Vercel, y que cubre los 15 proyectos) pide
  // TWILIO_PHONE_NUMBER, que es además como lo llama la consola de Twilio.
  // El código nació con TWILIO_NUMERO. Aceptar los dos evita el peor caso:
  // cargar la variable siguiendo el manual, que el código la ignore, y no
  // tener ningún error que lo explique — el ChatVoice simplemente no atiende.
  twilioNumero: ['TWILIO_NUMERO', 'TWILIO_PHONE_NUMBER'],
  deepgramApiKey: 'DEEPGRAM_API_KEY',
  elevenlabsApiKey: 'ELEVENLABS_API_KEY',
  elevenlabsVoiceId: 'ELEVENLABS_VOICE_ID',
  crmWebhookUrl: 'CRM_WEBHOOK_URL',
  adminKey: 'ADMIN_KEY',
  demoLimite: 'DEMO_LIMITE',      // '1' = instancia de demostración con cupo
  demoMaxUsos: 'DEMO_MAX_USOS',   // usos gratis antes de bloquear (default 3)
  // '1' = dejar el chat del agente ABIERTO a visitantes sin credencial.
  // Apagado por default: en el sitio de venta, un chat abierto le regala a
  // cualquiera —competencia incluida— cómo cotiza y agenda el asistente, que
  // es el trabajo de ingeniería del producto (ver store/solicitudes-demo.js).
  // Se prende sólo si hosteás TU propio servidor y embebés public/widget.js en
  // tu web para que te escriban TUS clientes: ese widget no manda credencial.
  demoPublica: 'DEMO_PUBLICA',
  // A dónde avisar cuando alguien pide una demo. Sin esto el pedido igual se
  // guarda y se ve en /monitor.html, pero no llega ningún mail.
  emailDemos: 'EMAIL_DEMOS',
  // A dónde avisar cuando alguien inicia un checkout de verdad (llegó a
  // MercadoPago con un init_point real, no solo abrió /comprar.html). Sirve
  // para decidir EN VIVO si conviene subir de plan una plataforma que cobra
  // por uso (ej. Vercel Pro) recién cuando hay intención de compra real, en
  // vez de pagarla de antemano sin saber si va a entrar una venta. Si no está
  // configurada, cae en emailDemos (mismo dueño, misma bandeja, un env menos
  // que cargar); vacía del todo = sin aviso, el pedido igual queda en
  // /monitor.html.
  emailAlertaCompra: 'EMAIL_ALERTA_COMPRA',
  costoInputMusd: 'COSTO_INPUT_MUSD',   // USD por millón de tokens de entrada (ref)
  costoOutputMusd: 'COSTO_OUTPUT_MUSD', // USD por millón de tokens de salida (ref)
  // Créditos de IA (modo SaaS): el vendedor pone su key y le vende créditos a
  // cada cuenta. '0' = desactivado (cada cuenta trae su propia key/BYOK).
  creditosSaas: 'CREDITOS_SAAS',
  creditosMargen: 'CREDITOS_MARGEN',    // margen sobre el costo crudo (default 2.5)
  creditosBono: 'CREDITOS_BONO',        // saldo gratis de bienvenida en USD (default 3)
  mercadopagoToken: 'MERCADOPAGO_TOKEN', // Access Token de MercadoPago (cobros → payout a tu banco)
  // El paquete de escritorio (.exe, Electron) pesa 100+ MB — no vive en el
  // repo/deploy, se aloja aparte (GitHub Releases, etc.) y /descargar
  // redirige ahí cuando no encuentra el archivo local. Ver npm run empaquetar-exe.
  descargaExeUrl: 'DESCARGA_EXE_URL',
  // Emails transaccionales (bienvenida, prueba por vencer, licencia, créditos):
  // API key de resend.com (tier gratis). Sin ella no se envía nada (no-op).
  resendApiKey: 'RESEND_API_KEY',
  emailFrom: 'EMAIL_FROM',              // remitente verificado, ej. "MV <hola@tudominio.com>"
  piperBin: 'PIPER_BIN',          // binario de Piper (default 'piper' en el PATH)
  piperVoz: 'PIPER_VOZ',          // ruta al modelo de voz .onnx (default voces/es_AR-daniela-high.onnx)
  // ID del plan recurrente (Preapproval) de MercadoPago para el plan Full —
  // se crea solo la primera vez que alguien elige suscripción y se cachea acá
  // para no crear un plan nuevo en cada intento de compra.
  preapprovalPlanFull: 'PREAPPROVAL_PLAN_FULL',
  // Secreto de firma de los tokens de sesión del modo SaaS multi-cliente
  // (autogenerado la primera vez; ver store/cuentas.js).
  jwtSecret: 'JWT_SECRET',
  // ID del plan recurrente SaaS (suscripción mensual hosteada) en MercadoPago.
  preapprovalPlanSaas: 'PREAPPROVAL_PLAN_SAAS',
  // Licencia de ESTA copia descargada (si se vendió con suscripción Pro IA):
  // se usa para chequear periódicamente contra el servidor central si sigue
  // activa. Se completa en /config.html con el código que llegó al comprar.
  // También levanta el candado de la prueba gratis de la copia descargada.
  licenciaLocal: 'MV_LICENCIA',
  // Fecha (ISO) del primer arranque de la copia descargada: arranca la prueba
  // gratis de N días (DIAS_PRUEBA, default 7). Se estampa solo. Al vencer, el
  // programa se bloquea hasta ingresar la licencia que llega al pagar.
  pruebaInicio: 'PRUEBA_INICIO'
};
const CLAVES = Object.keys(ENV);
const SECRETAS = new Set([
  'anthropicApiKey', 'openaiApiKey', 'geminiApiKey', 'grokApiKey', 'copilotApiKey',
  'compatibleApiKey', 'whatsappToken', 'whatsappVerifyToken',
  'whatsappAppSecret',
  'twilioAuthToken', 'deepgramApiKey', 'elevenlabsApiKey', 'adminKey', 'mercadopagoToken',
  'jwtSecret', 'resendApiKey'
]);

// Valor de una clave leído del entorno. ENV[k] puede ser un nombre o VARIOS:
// un mismo dato a veces llega con distinto nombre según quién configure (el
// manual de producción, la consola del proveedor, o el nombre histórico del
// código). Se prueban en orden y gana el primero DEFINIDO.
//
// El criterio es `!== undefined`, no "no vacío", para no cambiar lo que ya
// hacía `process.env[ENV[k]] ?? ...`: una variable puesta en vacío significa
// "configurada en vacío" y sigue ganándole al valor embebido, igual que antes.
function desdeEntorno(nombres) {
  for (const n of (Array.isArray(nombres) ? nombres : [nombres])) {
    if (process.env[n] !== undefined) return process.env[n];
  }
  return undefined;
}

// Clave/config EMBEBIDA por el vendedor (oculta, base64) que viaja con el
// producto. Es el default de más baja prioridad: nunca se expone por la API.
const EMBEBIDA_FILE = join(here, '../clave-embebida.b64');
function leerEmbebida() {
  try {
    if (!existsSync(EMBEBIDA_FILE)) return {};
    const json = Buffer.from(readFileSync(EMBEBIDA_FILE, 'utf8').trim(), 'base64').toString('utf8');
    return JSON.parse(json);
  } catch { return {}; }
}

let cache = null;
function cargar() {
  if (cache) return cache;
  const archivo = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
  const embebida = leerEmbebida();
  cache = {};
  // Prioridad: config.json (runtime) > variable de entorno > clave embebida.
  //
  // Un valor VACÍO en el archivo cuenta como "nunca se configuró", no como
  // "configurado en vacío". La diferencia importa porque setConfig guarda las
  // 49 claves de una, incluidas las que nadie tocó: con `??` (que solo cae en
  // null/undefined) esas cadenas vacías pisaban a la variable de entorno para
  // siempre. O sea el camino más normal del mundo —arrancar la app, ver que
  // falta configurar algo, cargar las claves en .env, reiniciar— dejaba de
  // funcionar en silencio, y no había nada en pantalla que lo explicara.
  for (const k of CLAVES) {
    const guardado = archivo[k];
    cache[k] = (guardado != null && String(guardado) !== '')
      ? guardado
      : (desdeEntorno(ENV[k]) ?? embebida[k] ?? '');
  }
  return cache;
}

/**
 * Valor actual de una clave (''si no está configurada). Si hay una cuenta
 * SaaS activa en el contexto (ver store/contextoCuenta.js), sus overrides
 * pisan la configuración global — así cotizador/agente/agenda/canales usan
 * el oficio, país, precios y credenciales de ESA cuenta sin cambios de código.
 * Los overrides no aplican a las claves del vendedor (admin, pagos, licencia).
 */
const NUNCA_OVERRIDE = new Set(['adminKey', 'mercadopagoToken', 'jwtSecret', 'licenciaLocal', 'demoLimite', 'demoMaxUsos', 'demoPublica', 'emailDemos', 'emailAlertaCompra', 'sitioUrl', 'preapprovalPlanFull', 'preapprovalPlanSaas', 'resendApiKey', 'emailFrom', 'descargaExeUrl']);
// Credenciales de los CANALES (y la voz): son de quien las paga. Una cuenta SaaS
// que no cargó las suyas no hereda las de la instancia: con la herencia, una
// cuenta de prueba —registro gratis, sin verificar el email— compraba números,
// hacía llamadas y mandaba WhatsApp con el saldo del dueño del servidor.
const SIN_HERENCIA = new Set([
  'whatsappToken', 'whatsappPhoneId', 'whatsappVerifyToken', 'whatsappAppSecret',
  'twilioAccountSid', 'twilioAuthToken', 'twilioNumero',
  'deepgramApiKey', 'elevenlabsApiKey', 'elevenlabsVoiceId'
]);
export function get(clave) {
  const ov = overridesActivos();
  if (ov && SIN_HERENCIA.has(clave)) return ov[clave] || '';
  // La clave del proveedor "compatible" viaja a la URL que dice la config: si la
  // cuenta puso SU URL, va con SU clave. Si no, bastaba apuntar la URL a un
  // servidor propio para recibir la clave global en el header Authorization.
  if (ov && clave === 'compatibleApiKey' && ov.compatibleBaseUrl) return ov[clave] || '';
  if (ov && !NUNCA_OVERRIDE.has(clave) && ov[clave] !== undefined && ov[clave] !== '') return ov[clave];
  // Demo pública multiidioma: el visitante eligió un país → forzamos solo el
  // 'pais' (idioma/moneda) para esa request, sin cuenta SaaS de por medio.
  if (clave === 'pais') { const pd = paisDemoActivo(); if (pd) return pd; }
  return cargar()[clave] || '';
}

/** Copia de toda la configuración (con secretos en claro; uso interno). */
export function getConfig() { return { ...cargar() }; }

/** Actualiza y persiste. Solo toca las claves presentes en el patch. */
export function setConfig(patch = {}) {
  const actual = cargar();
  for (const k of CLAVES) {
    if (k in patch && patch[k] !== undefined && patch[k] !== null) {
      actual[k] = String(patch[k]).trim();
    }
  }
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(actual, null, 2));
  cache = actual;
  return getConfigPublico();
}

/**
 * Lista de profesionales/trabajadores de la cuenta (para estudios con más de
 * uno, ej. 3 electricistas). Si no se cargó ninguno, devuelve un único
 * profesional implícito armado con los campos sueltos de siempre
 * (nombreProfesional/oficioProfesional/horarioInicio.../almuerzoInicio.../diasLibres) — así
 * las cuentas de un solo profesional no necesitan migrar nada.
 */
export function listarProfesionales() {
  try {
    const lista = JSON.parse(get('profesionales') || '[]');
    if (Array.isArray(lista) && lista.length) return lista;
  } catch { /* config guardada inválida: cae al default de abajo */ }
  return [{
    id: 'default',
    nombre: get('nombreProfesional') || 'Profesional',
    oficio: get('oficioProfesional') || 'electricista',
    horarioInicio: get('horarioInicio') || '08:00',
    horarioFin: get('horarioFin') || '19:00',
    almuerzoInicio: get('almuerzoInicio') || '12:30',
    almuerzoFin: get('almuerzoFin') || '13:30',
    diasLibres: get('diasLibres') || '0'
  }];
}

/** Lista cruda guardada (sin sintetizar el default) — para el editor de equipo de /config.html: vacía si no se cargó ningún profesional todavía. */
export function profesionalesGuardados() {
  try {
    const lista = JSON.parse(get('profesionales') || '[]');
    return Array.isArray(lista) ? lista : [];
  } catch { return []; }
}

/** Un profesional puntual por id (o el primero de la lista si no se especifica/no existe). */
export function obtenerProfesional(id) {
  const lista = listarProfesionales();
  return lista.find((p) => p.id === id) || lista[0];
}

/** Guarda la lista completa de profesionales del equipo (reemplaza la anterior). */
function slug(texto) {
  return String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

/** Sanitiza una lista de profesionales (ids slugificados, defaults de jornada) sin persistirla — la persistencia depende de si es la config global o la de una cuenta SaaS. */
export function normalizarProfesionales(lista) {
  return (Array.isArray(lista) ? lista : [])
    .map((p, i) => ({
      id: slug(p.id || p.nombre) || `prof-${i + 1}`,
      nombre: String(p.nombre || '').trim(),
      oficio: String(p.oficio || '').trim(),
      horarioInicio: String(p.horarioInicio || '08:00').trim(),
      horarioFin: String(p.horarioFin || '19:00').trim(),
      almuerzoInicio: String(p.almuerzoInicio || '12:30').trim(),
      almuerzoFin: String(p.almuerzoFin || '13:30').trim(),
      diasLibres: String(p.diasLibres ?? '0').trim()
    }))
    .filter((p) => p.nombre);
}

export function guardarProfesionales(lista) {
  const limpia = normalizarProfesionales(lista);
  setConfig({ profesionales: JSON.stringify(limpia) });
  return limpia;
}

// Nunca exponemos ni un fragmento del secreto: solo si está configurado o no.
const mask = (v) => (v ? '(configurada)' : '');

/**
 * Configuración para mostrar en el panel: secretos enmascarados + un resumen
 * de qué canales quedan activos con lo cargado.
 */
export function getConfigPublico() {
  const c = cargar();
  const out = {};
  for (const k of CLAVES) out[k] = SECRETAS.has(k) ? mask(c[k]) : c[k];
  // La IA queda activa con la key del proveedor elegido (Claude/OpenAI/Gemini).
  const prov = (c.proveedorIA || 'claude').toLowerCase();
  const claveProv = prov === 'openai' ? c.openaiApiKey : prov === 'gemini' ? c.geminiApiKey : c.anthropicApiKey;
  out.estado = {
    ia: !!claveProv,
    claude: !!claveProv, // compat: la UI vieja usa 'claude' para el badge de IA
    whatsapp: !!(c.whatsappToken && c.whatsappPhoneId),
    voz: !!(c.twilioAccountSid && c.twilioAuthToken),
    vozPremium: !!(c.deepgramApiKey && c.elevenlabsApiKey && c.twilioAccountSid),
    crm: !!c.crmWebhookUrl
  };
  // App de escritorio: la clave de admin nunca se pide (ver soloAdmin en
  // server.js) — el panel usa esto para no mostrar un campo que no hace nada.
  out.escritorio = !!process.env.MV_ESCRITORIO;
  return out;
}
