import type { NextRequest } from "next/server";
import { verifySessionToken } from "@/lib/session";
import { SESSION_MAX_AGE_MS } from "@/lib/constants";
import { serviceClient } from "@/lib/supabase-service";

/**
 * El cliente_id sale SIEMPRE del token firmado, nunca de lo que mande el navegador.
 * Además se comprueba que el admin no haya cerrado las sesiones del miembro.
 */
export async function memberFromRequest(req: NextRequest): Promise<{ clienteId: string } | null> {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  const sesion = verifySessionToken(token, SESSION_MAX_AGE_MS);
  if (!sesion) return null;
  const { data } = await serviceClient().from("clientes").select("acceso_version").eq("id", sesion.clienteId).maybeSingle();
  return data?.acceso_version === sesion.version ? { clienteId: sesion.clienteId } : null;
}
