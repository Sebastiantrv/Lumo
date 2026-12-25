import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { memberFromRequest } from "@/lib/member-auth";
import { serviceClient } from "@/lib/supabase-service";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El miembro ya vio su tarjeta de regalo. Solo puede marcar las suyas. */
export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? req.ip ?? "unknown";
  if (!checkRateLimit(`regalo-visto:${ip}`, 30, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  const member = await memberFromRequest(req);
  if (!member) {
    return NextResponse.json({ error: "Sesión inválida o expirada" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  if (typeof body?.id !== "string" || !UUID.test(body.id)) {
    return NextResponse.json({ error: "Solicitud inválida" }, { status: 400 });
  }

  const { error } = await serviceClient()
    .from("movimientos_balance")
    .update({ aviso_pendiente: false })
    .eq("id", body.id)
    .eq("cliente_id", member.clienteId);
  if (error) {
    console.error("[regalo-visto]", error.message);
    return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
