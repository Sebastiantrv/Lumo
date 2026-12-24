import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { memberFromRequest } from "@/lib/member-auth";
import { serviceClient } from "@/lib/supabase-service";

export const dynamic = "force-dynamic";

/** Todo lo que pinta el dashboard de Mi LUMO, filtrado al miembro de la sesión. */
export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? req.ip ?? "unknown";
  if (!checkRateLimit(`datos:${ip}`, 60, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  const member = memberFromRequest(req);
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

  const [formulas, recetas, pedidos, movimientos] = await Promise.all([
    db.from("formulas").select("id, nombre, slug, color_acento, precio").order("nombre"),
    // Solo nombres de ingredientes: los gramajes no salen del servidor.
    db.from("recetas").select("formula_id, ingredientes(nombre)"),
    db
      .from("pedidos")
      .select("id, cantidad, estado, dia_entrega, formula_id, token, numero_pedido, created_at, formulas(nombre, color_acento)")
      .eq("cliente_id", member.clienteId)
      .order("dia_entrega", { ascending: false }),
    db
      .from("movimientos_balance")
      .select("id, tipo, monto, descripcion, referencia_pedido, created_at, origen, mensaje, aviso_pendiente")
      .eq("cliente_id", member.clienteId)
      .order("created_at", { ascending: false }),
  ]);

  const failed = [formulas, recetas, pedidos, movimientos].find((r) => r.error);
  if (failed) {
    console.error("[mi-lumo/datos]", failed.error?.message);
    return NextResponse.json({ error: "No pudimos cargar tus datos" }, { status: 500 });
  }

  const tokens = Array.from(
    new Set((pedidos.data ?? []).map((p) => p.token).filter((t): t is string => !!t))
  );
  const feedback = tokens.length
    ? await db.from("feedback").select("pedido_token").in("pedido_token", tokens)
    : { data: [] as { pedido_token: string }[] };

  return NextResponse.json({
    formulas: formulas.data,
    recetas: recetas.data,
    pedidos: pedidos.data,
    movimientos: movimientos.data,
    feedbackTokens: (feedback.data ?? []).map((f) => f.pedido_token),
  });
}
