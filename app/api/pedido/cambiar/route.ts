import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { serviceClient } from "@/lib/supabase-service";
import { fetchConfig, formatHoraLimite } from "@/lib/config";
import { entregaAbierta, isCutoffPassed } from "@/lib/dates";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cancelar o mover un pedido, sin aprobación, antes de la hora límite. */
export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? req.ip ?? "unknown";
  if (!checkRateLimit(`cambiar:${ip}`, 10)) {
    return NextResponse.json({ error: "Demasiados intentos. Espera un minuto." }, { status: 429 });
  }
  const { token, accion, dia } = (await req.json().catch(() => null)) ?? {};
  if (typeof token !== "string" || !UUID.test(token) || !["cancelar", "mover"].includes(accion)) {
    return NextResponse.json({ error: "Solicitud inválida" }, { status: 400 });
  }

  const db = serviceClient();
  const { data: pedidos } = await db.from("pedidos").select("dia_entrega")
    .eq("token", token).in("estado", ["pendiente", "confirmado"]);
  if (!pedidos?.length) {
    return NextResponse.json({ error: "Este pedido ya no admite cambios." }, { status: 400 });
  }

  const config = await fetchConfig();
  const hora = formatHoraLimite(config.horaLimiteCambios);
  if (pedidos.some((p) => isCutoffPassed(p.dia_entrega, config.horaLimiteCambios))) {
    return NextResponse.json({ error: `Los cambios cierran a las ${hora} del día anterior a tu entrega.` }, { status: 400 });
  }
  if (accion === "mover" && (typeof dia !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dia)
      || !entregaAbierta(dia, config.diasEntrega, config.horaLimiteCambios))) {
    return NextResponse.json({ error: "Elige otro día de entrega." }, { status: 400 });
  }

  const { error } = accion === "cancelar"
    ? await db.rpc("miembro_cancelar_pedido", { p_token: token })
    : await db.rpc("miembro_mover_pedido", { p_token: token, p_dia: dia });
  if (error) {
    // Los mensajes de regla de negocio empiezan así; lo demás no se expone.
    const conocido = /^(Este pedido|Ese día)/.test(error.message);
    if (!conocido) console.error("[pedido/cambiar]", error.message);
    return NextResponse.json({ error: conocido ? error.message : "No pudimos hacer el cambio." }, { status: conocido ? 400 : 500 });
  }
  return NextResponse.json({ ok: true });
}
