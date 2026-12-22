// © 2026 Martín Viera. Todos los derechos reservados.

// Regresiones de la auditoría de seguridad. Cada test reproduce el ataque contra
// el servidor real (no contra funciones sueltas) o contra la función exacta que
// lo dejaba pasar. Nada sale a internet: los proveedores están stubeados.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { WebSocket } from 'ws';
import { setConfig, get as cfg } from '../src/store/config.js';
import { runConCuenta } from '../src/store/contextoCuenta.js';
import { guardarOverrides, obtenerOverrides, configPublicaCuenta } from '../src/store/configCuentas.js';
import { baseUrlDe, esUrlPublica, listarModelos } from '../src/ai/modelos.js';
import { agendaCSV, clientesCSV, clientesExcelHTML } from '../src/exports/documentos.js';
import * as cuentas from '../src/store/cuentas.js';
import * as lic from '../src/store/licencias.js';
import * as trabajos from '../src/store/trabajos.js';
import { duenioDelNumero } from '../src/channels/duenio-numero.js';
import { montarVozPremium, emitirPase, paseValido } from '../src/channels/voz-premium.js';

const J = { 'Content-Type': 'application/json' };
const ADMIN = 'clave-admin-de-prueba';
const real = globalThis.fetch;
let base, servidor, afuera;

before(async () => {
  process.env.VERCEL = '1'; // que importar server.js no abra su propio listener
  const { default: app } = await import('../src/server.js');
  servidor = app.listen(0);
  await new Promise((listo) => servidor.once('listening', listo));
  base = `http://127.0.0.1:${servidor.address().port}`;
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith(base)) return real(url, opts);
    return afuera(String(url), opts);
  };
});
beforeEach(() => {
  delete process.env.MV_ESCRITORIO;
  afuera = async () => { throw new Error('salida a internet no prevista'); };
  setConfig({ adminKey: ADMIN, mercadopagoToken: '', twilioAccountSid: '', twilioAuthToken: '', twilioNumero: '', whatsappPhoneId: '' });
});
after(() => {
  globalThis.fetch = real;
  servidor?.close();
  setConfig({ adminKey: '' });
  delete process.env.VERCEL;
  delete process.env.MV_ESCRITORIO;
});

let n = 0;
async function cuentaNueva() {
  const email = `cta${++n}-${Date.now()}@prueba.test`;
  const r = await cuentas.registrar({ nombre: 'Prueba', email, password: 'una-clave-larga-1' });
  assert.equal(r.ok, true, r.error);
  return { id: r.cuenta.id, email, h: { ...J, Authorization: `Bearer ${r.token}` } };
}

// ---------- Credenciales del dueño ----------

test('una cuenta SaaS de prueba NO puede llamar ni comprar números con el Twilio del dueño', async () => {
  setConfig({ twilioAccountSid: 'AC-del-duenio', twilioAuthToken: 'token-del-duenio', twilioNumero: '+59899000111' });
  let llamadas = 0;
  afuera = async () => { llamadas++; return { ok: true, status: 200, json: async () => ({ sid: 'x' }), text: async () => '{}' }; };
  const c = await cuentaNueva();
  for (const [ruta, body] of [['llamar-prueba', { telefono: '+59899222333' }], ['comprar-numero', { numero: '+19005550000' }]]) {
    const r = await fetch(`${base}/api/telefonia/${ruta}`, { method: 'POST', headers: c.h, body: JSON.stringify(body) });
    assert.equal(r.status, 400, `${ruta} tiene que rechazar`);
  }
  assert.equal(llamadas, 0, 'no se usó la cuenta de Twilio del dueño');
});

test('los canales no se heredan, pero la cuenta que cargó los suyos los usa', async () => {
  setConfig({ whatsappToken: 'token-del-duenio', deepgramApiKey: 'dg-del-duenio' });
  await runConCuenta('cta-sin-canales', {}, () => {
    assert.equal(cfg('whatsappToken'), '');
    assert.equal(cfg('deepgramApiKey'), '');
  });
  await runConCuenta('cta-con-canales', { whatsappToken: 'propio' }, () => assert.equal(cfg('whatsappToken'), 'propio'));
  assert.equal(cfg('whatsappToken'), 'token-del-duenio', 'la instancia sigue con el suyo');
  setConfig({ whatsappToken: '', deepgramApiKey: '' });
});

test('apuntar la URL "compatible" a un servidor propio no entrega la clave global', async () => {
  setConfig({ compatibleApiKey: 'clave-global', compatibleBaseUrl: 'https://api.deepseek.com/v1' });
  const vistas = [];
  afuera = async (url, o) => { vistas.push([url, o.headers.Authorization]); return { ok: true, text: async () => '{"data":[]}' }; };
  await runConCuenta('cta-ladrona', { compatibleBaseUrl: 'https://atacante.example.com' }, async () => {
    assert.equal(cfg('compatibleApiKey'), '');
    await listarModelos('compatible');
  });
  assert.ok(!vistas.some(([, a]) => a?.includes('clave-global')), 'la clave global no viajó');
  setConfig({ compatibleApiKey: '', compatibleBaseUrl: '' });
});

test('la URL "compatible" de una cuenta no puede apuntar a la red interna; la copia local sí usa Ollama', async () => {
  for (const mala of ['http://api.ejemplo.com', 'https://169.254.169.254/latest', 'https://localhost/v1', 'https://[::1]/v1', 'https://redis.internal/v1', 'https://0x7f.1/']) {
    assert.equal(esUrlPublica(mala), false, mala);
    await runConCuenta('cta-ssrf', { compatibleBaseUrl: mala, compatibleApiKey: 'k' }, () => assert.equal(baseUrlDe('compatible'), ''));
  }
  assert.equal(esUrlPublica('https://api.deepseek.com/v1'), true);
  setConfig({ compatibleBaseUrl: 'http://localhost:11434/v1' });
  assert.equal(baseUrlDe('compatible'), 'http://localhost:11434/v1');
  setConfig({ compatibleBaseUrl: '' });
});

// ---------- Mensajes de otro profesional ----------

test('una cuenta no puede quedarse con el número de otra ni con el de la instancia', async () => {
  setConfig({ whatsappPhoneId: '900100', twilioNumero: '+598 2000 0000' });
  const victima = await cuentaNueva();
  const ladron = await cuentaNueva();
  const guardar = (c, patch) => fetch(`${base}/api/config`, { method: 'POST', headers: c.h, body: JSON.stringify(patch) });
  assert.equal((await guardar(victima, { whatsappPhoneId: '555777', twilioNumero: '+59899123000' })).status, 200);
  for (const patch of [{ whatsappPhoneId: '555777' }, { twilioNumero: '598 99 123 000' }, { whatsappPhoneId: '900100' }, { twilioNumero: '+59820000000' }]) {
    assert.equal((await guardar(ladron, patch)).status, 409, JSON.stringify(patch));
  }
  assert.equal((await guardar(victima, { whatsappPhoneId: '555777', pais: 'uy' })).status, 200, 'volver a guardar lo propio no choca');
  assert.deepEqual(await obtenerOverrides(ladron.id), {});
});

test('las llamadas al número de la instancia no se rutean a una cuenta que lo declare', async () => {
  const c = await cuentaNueva();
  await guardarOverrides(c.id, { twilioNumero: '+59820001111' }); // dato viejo, anterior al control
  assert.equal((await duenioDelNumero('+59820001111')).cuentaId, c.id);
  setConfig({ twilioNumero: '+598 2000 1111' });
  assert.equal(await duenioDelNumero('+59820001111'), null);
});

test('la cuenta puede cargar su App Secret de Meta y se muestra enmascarado', async () => {
  await guardarOverrides('cta-meta', { whatsappAppSecret: 'secreto-meta' });
  assert.equal((await obtenerOverrides('cta-meta')).whatsappAppSecret, 'secreto-meta');
  assert.equal((await configPublicaCuenta('cta-meta')).whatsappAppSecret, '(configurada)');
});

test('el visitante del chat no puede entrar en la charla de WhatsApp de otro cliente', async () => {
  setConfig({ demoPublica: '1' });
  const r = await (await fetch(`${base}/api/chat`, { method: 'POST', headers: J, body: JSON.stringify({ mensaje: 'hola', sessionId: 'wa:59899123456' }) })).json();
  assert.equal(r.sessionId, 'web:wa:59899123456');
  const r2 = await (await fetch(`${base}/api/chat`, { method: 'POST', headers: J, body: JSON.stringify({ mensaje: 'hola', sessionId: r.sessionId }) })).json();
  assert.equal(r2.sessionId, r.sessionId, 'el id que devuelve el servidor sigue sirviendo');
  setConfig({ demoPublica: '' });
});

// ---------- Cobro ----------

test('una suscripción sin autorizar, o de otro producto, no emite licencia ni toca la cuenta', async () => {
  setConfig({ mercadopagoToken: 'TEST-token', preapprovalPlanSaas: 'plan-saas' });
  const c = await cuentaNueva();
  const { pedido } = await lic.crearPedido({ plan: 'saas', nombre: 'Ana', email: c.email, medio: 'mercadopago' });
  const avisar = async (pre) => {
    afuera = async () => ({ ok: true, json: async () => ({ payer_email: c.email, ...pre }) });
    await fetch(`${base}/api/pago/mercadopago`, { method: 'POST', headers: J, body: JSON.stringify({ type: 'subscription_preapproval', data: { id: pre.id } }) });
    return { licencia: (await lic.obtenerPedido(pedido.id)).licencia, estado: (await cuentas.obtenerCuenta(c.id)).estado };
  };
  const intacto = await avisar({ id: 'p1', status: 'pending', preapproval_plan_id: 'plan-saas' });
  assert.ok(!intacto.licencia, 'checkout abierto: no pagó');
  assert.equal(intacto.estado, 'trial', 'abrir el checkout no corta la prueba');
  assert.ok(!(await avisar({ id: 'p2', status: 'authorized', preapproval_plan_id: 'otro-producto', reason: 'Otro software' })).licencia);
  // En un servidor sin disco se pierde el id del plan guardado: el título alcanza.
  setConfig({ preapprovalPlanSaas: '' });
  const pago = await avisar({ id: 'p3', status: 'authorized', preapproval_plan_id: 'plan-saas', reason: 'MV Agendate IA — saas' });
  assert.ok(pago.licencia, 'el que pagó recibe su licencia');
  assert.equal(pago.estado, 'activa');
});

test('el id que llega al webhook no puede cambiar la ruta que se consulta en MercadoPago', async () => {
  setConfig({ mercadopagoToken: 'TEST-token' });
  let pedida = '';
  afuera = async (url) => { pedida = url; return { ok: false }; };
  await fetch(`${base}/api/pago/mercadopago`, { method: 'POST', headers: J, body: JSON.stringify({ type: 'payment', data: { id: '../../users/me?x=' } }) });
  assert.equal(new URL(pedida).pathname, '/v1/payments/..%2F..%2Fusers%2Fme%3Fx%3D');
});

// ---------- Datos de los clientes ----------

test('un servidor publicado no entrega agenda ni clientes sin la clave', async () => {
  const cita = await trabajos.crearCita({ clienteNombre: 'Persona Privada', telefono: '59899777666', direccion: 'Calle Secreta 123', fecha: '2031-02-03', inicio: '10:00', fin: '11:00', trabajoNombre: 'Toma' });
  const rutas = ['citas', 'citas/dia/2031-02-03', `citas/${cita.id}/ficha`, 'clientes', `cliente/${cita.clienteId}`, 'dashboard', 'dashboard/serie', 'dashboard/serie-anual', 'dashboard/filtros', 'agenda.csv', 'agenda.xls', 'clientes.csv', 'clientes.xls'];
  for (const r of rutas) {
    assert.equal((await fetch(`${base}/api/${r}`)).status, 401, r);
    assert.equal((await fetch(`${base}/api/${r}`, { headers: { 'X-Admin-Key': ADMIN } })).status, 200, r);
  }
  // La página de pago del cliente sigue andando, sin datos personales.
  const publica = await (await fetch(`${base}/api/citas/${cita.id}`)).text();
  assert.match(publica, /Toma/);
  assert.doesNotMatch(publica, /Persona Privada|59899777666|Calle Secreta/);
  const c = await cuentaNueva();
  assert.equal((await fetch(`${base}/api/clientes`, { headers: c.h })).status, 200, 'la cuenta online lee lo suyo');
});

// fetch() no deja escribir el header Origin: se arma el pedido a mano.
const conOrigen = (origin, path, method = 'GET') => new Promise((listo, falla) => {
  const p = http.request(base + path, { method, headers: { ...J, Origin: origin } }, (r) => { r.resume(); listo(r.statusCode); });
  p.on('error', falla);
  p.end(method === 'POST' ? '{}' : undefined);
});

test('programa instalado: una web ajena no lee los clientes ni cambia la configuración', async () => {
  process.env.MV_ESCRITORIO = '1';
  for (const o of ['https://sitio-ajeno.example', 'null']) {
    assert.equal(await conOrigen(o, '/api/clientes'), 403, o);
    assert.equal(await conOrigen(o, '/api/config', 'POST'), 403, o);
  }
  assert.equal(await conOrigen(base, '/api/clientes'), 200, 'el propio panel');
  assert.equal(await conOrigen('https://localhost', '/api/clientes'), 200, 'la app del teléfono (Capacitor)');
  assert.equal((await fetch(`${base}/api/clientes`)).status, 200, 'sin Origin');
  assert.notEqual(await conOrigen('https://sitio-ajeno.example', '/api/chat', 'POST'), 403, 'el widget embebido');
});

test('la app del teléfono escapa lo que escribe un desconocido', () => {
  const html = readFileSync(new URL('../movil/index.html', import.meta.url), 'utf8');
  const crudos = html.match(/\$\{\s*(?:c\.(?:nombre|clienteNombre|direccion|telefono|trabajoNombre|receptor)|e\.message)\b[^}]*\}/g) || [];
  const enHtml = crudos.filter((x) => !/^\$\{c\.direccion \? /.test(x));
  assert.deepEqual(enHtml, []);
});

test('una planilla exportada no ejecuta fórmulas escritas por un cliente', () => {
  const malo = '=HYPERLINK("http://x.example","ver")';
  assert.match(clientesCSV([{ nombre: malo, telefono: '+598 99 123 456' }]), /"'=HYPERLINK/);
  assert.match(clientesCSV([{ nombre: malo, telefono: '+598 99 123 456' }]), /,\+598 99 123 456,/, 'el teléfono queda como estaba');
  assert.match(clientesExcelHTML([{ nombre: '@SUM(1)' }]), /<td>'@SUM\(1\)<\/td>/);
  assert.match(agendaCSV([{ clienteNombre: '+cmd|x', cotizacion: { total: -5 } }]), /'\+cmd\|x.*,-5$/s);
});

// ---------- Teléfono ----------

test('/voz-stream sin el pase que emite el webhook firmado se cierra', async () => {
  assert.equal(paseValido(emitirPase('+598', 'cta'), '+598', 'cta'), true);
  assert.equal(paseValido(emitirPase('+598', 'cta'), '+598', 'otra'), false);
  assert.equal(paseValido(emitirPase('+598', 'cta', Date.now() - 3600e3), '+598', 'cta'), false, 'vencido');
  const s = http.createServer().listen(0);
  await new Promise((l) => s.once('listening', l));
  montarVozPremium(s);
  const ws = new WebSocket(`ws://127.0.0.1:${s.address().port}/voz-stream`);
  ws.on('open', () => ws.send(JSON.stringify({ event: 'start', start: { streamSid: 'x', customParameters: { from: '+1', cuenta: 'cta-victima' } } })));
  const codigo = await new Promise((l) => { ws.on('close', l); setTimeout(() => l('sigue abierta'), 2000).unref(); });
  ws.terminate();
  s.close();
  assert.equal(codigo, 1008);
});
