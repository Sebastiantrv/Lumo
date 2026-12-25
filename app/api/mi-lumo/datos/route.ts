import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { memberFromRequest } from "@/lib/member-auth";
import { serviceClient } from "@/lib/supabase-service";
import { getCatalogo } from "@/lib/catalogo-server";

export const dynamic = "force-dynamic";

/** Todo lo que pinta el dashboard de Mi LUMO, filtrado al miembro de la sesión. */
export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? req.ip ?? "unknown";
  if (!checkRateLimit(`datos:${ip}`, 60, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  const member = await memberFromRequest(req);
  if (!member) {
    return NextResponse.json({ error: "Sesión inválida o expirada" }, { status: 401 });
  }

  const db = serviceClient();
  const { data: cliente, error: clienteError } = await db
    .from("clientes")
    .select("activo")
    .eq("id", member.clienteId)
    .maybeSingle();
  if (clienteError) {
    return NextResponse.json({ error: "No pudimos cargar tus datos" }, { status: 500 });
  }
  if (!cliente?.activo) {
    return NextResponse.json({ error: "Cliente inactivo" }, { status: 403 });
  }

  const catalogo = await getCatalogo().catch((error) => {
    console.error("[mi-lumo/datos]", error);
    return null;
  });

  const [pedidos, movimientos] = await Promise.all([
    db
      .from("pedidos")
      .select("id, cantidad, estado, dia_entrega, formula_id, presentacion_id, presentacion_nombre, token, numero_pedido, created_at, cancelado_mensaje, aviso_cancelacion, formulas(nombre, color_acento)")
      .eq("cliente_id", member.clienteId)
      .order("dia_entrega", { ascending: false }),
    db
      .from("movimientos_balance")
      .select("id, tipo, monto, descripcion, referencia_pedido, created_at, origen, mensaje, aviso_pendiente")
      .eq("cliente_id", member.clienteId)
      .order("created_at", { ascending: false }),
  ]);

  const failed = [pedidos, movimientos].find((r) => r.error);
  if (failed || !catalogo) {
    console.error("[mi-lumo/datos]", failed?.error?.message ?? "sin catálogo");
    return NextResponse.json({ error: "No pudimos cargar tus datos" }, { status: 500 });
  }

  const tokens = Array.from(
    new Set((pedidos.data ?? []).map((p) => p.token).filter((t): t is string => !!t))
  );
  const feedback = tokens.length
    ? await db.from("feedback").select("pedido_token").in("pedido_token", tokens)
    : { data: [] as { pedido_token: string }[] };

  return NextResponse.json({
    productos: catalogo,
    pedidos: pedidos.data,
    movimientos: movimientos.data,
    feedbackTokens: (feedback.data ?? []).map((f) => f.pedido_token),
  });
}
