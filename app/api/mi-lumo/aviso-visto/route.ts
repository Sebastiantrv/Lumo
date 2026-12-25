import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { memberFromRequest } from "@/lib/member-auth";
import { serviceClient } from "@/lib/supabase-service";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El miembro ya vio el aviso de cancelación. Solo puede marcar los suyos. */
export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? req.ip ?? "unknown";
  if (!checkRateLimit(`aviso-visto:${ip}`, 30, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  const member = await memberFromRequest(req);
  if (!member) {
    return NextResponse.json({ error: "Sesión inválida o expirada" }, { status: 401 });
  }
  const { ids } = (await req.json().catch(() => null)) ?? {};
  if (!Array.isArray(ids) || !ids.length || ids.length > 50 || !ids.every((i) => typeof i === "string" && UUID.test(i))) {
    return NextResponse.json({ error: "Solicitud inválida" }, { status: 400 });
  }
  const { error } = await serviceClient().from("pedidos").update({ aviso_cancelacion: false })
    .in("id", ids).eq("cliente_id", member.clienteId);
  if (error) {
    console.error("[aviso-visto]", error.message);
    return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
