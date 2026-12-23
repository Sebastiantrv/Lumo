import type { NextRequest } from "next/server";
import { verifySessionToken } from "@/lib/session";
import { SESSION_MAX_AGE_MS } from "@/lib/constants";

/** El cliente_id sale SIEMPRE del token firmado, nunca de lo que mande el navegador. */
export function memberFromRequest(req: NextRequest): { clienteId: string } | null {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  return verifySessionToken(token, SESSION_MAX_AGE_MS);
}
