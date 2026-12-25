import { createHmac, timingSafeEqual } from "crypto";

// Falls back to the service-role key (already a server-only secret present
// in every deploy) so this works without a new required env var. Setting a
// dedicated SESSION_SECRET is still recommended — see recommendation below.
// Se resuelve al firmar (no al importar) para no romper el build sin variables.
function secret(): string {
  const value = process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (value) return value;
  // El repo es público: en producción un secreto de respaldo permitiría forjar sesiones.
  if (process.env.NODE_ENV === "production") {
    throw new Error("Falta SESSION_SECRET o SUPABASE_SERVICE_ROLE_KEY");
  }
  return "lumo-dev-fallback-secret";
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function leer(token: string | null | undefined): Record<string, unknown> | null {
  if (!token || typeof token !== "string") return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function firmar(data: Record<string, unknown>): string {
  const payload = Buffer.from(JSON.stringify(data)).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

/**
 * Opaque, HMAC-signed session token binding a browser session to one
 * cliente_id. The client only ever stores this string — never the raw
 * cliente_id or any client data — so hand-editing localStorage can't
 * forge a session for a different member without the server secret.
 *
 * `version` permite cerrar todas las sesiones de un miembro desde el admin.
 */
export function createSessionToken(clienteId: string, version = 1): string {
  return firmar({ cid: clienteId, v: version, iat: Date.now() });
}

export function verifySessionToken(token: string | null | undefined, maxAgeMs: number): { clienteId: string; version: number } | null {
  const parsed = leer(token);
  if (!parsed || typeof parsed.cid !== "string" || typeof parsed.iat !== "number") return null;
  if (Date.now() - parsed.iat > maxAgeMs) return null;
  return { clienteId: parsed.cid, version: Number(parsed.v ?? 1) };
}

/** Marca un navegador como ya activado. No sirve como sesión (no lleva `cid`). */
export function createDeviceToken(clienteId: string, version: number): string {
  return firmar({ did: clienteId, v: version });
}

export function isTrustedDevice(token: unknown, clienteId: string, version: number): boolean {
  const parsed = typeof token === "string" ? leer(token) : null;
  return parsed?.did === clienteId && Number(parsed.v) === version;
}

export function hashClave(clienteId: string, clave: string): string {
  return sign(`clave:${clienteId}:${clave}`);
}
