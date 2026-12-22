// © 2026 Martín Viera. Todos los derechos reservados.

// ¿De qué cuenta es la llamada que entró a este número? Lo usan las dos vías de
// voz, para que decidan igual.
import { getConfig } from '../store/config.js';
import { cuentaPorNumeroVoz } from '../store/configCuentas.js';
import { listarCuentaIds } from '../store/cuentas.js';

const digitos = (n) => String(n || '').replace(/\D/g, '');

/**
 * { cuentaId, overrides } de la cuenta SaaS dueña del número, o null si atiende
 * la configuración global. El número de la instancia se mira primero (igual que
 * el Phone Number ID en whatsapp.js): una cuenta que lo haya cargado como
 * propio no puede quedarse con sus llamadas.
 */
export async function duenioDelNumero(numero) {
  const propio = digitos(getConfig().twilioNumero);
  if (propio && propio === digitos(numero)) return null;
  return cuentaPorNumeroVoz(numero, await listarCuentaIds());
}
