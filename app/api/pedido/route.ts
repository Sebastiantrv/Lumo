import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { serviceClient } from "@/lib/supabase-service";
import { resumenCancelacion, textoCancelacion } from "@/lib/cancelacion";

export const dynamic = "force-dynamic";

/** Lo único que sale del servidor para quien tenga el enlace del pedido. */
const PUBLIC_FIELDS = [
  "id", "token", "numero_pedido", "estado", "cantidad", "dia_entrega", "created_at",
  "hora_preparado", "hora_entrega_estimada", "ingredientes_excluidos", "notas",
  "formulas", "presentacion_nombre", "cancelado_mensaje",
];

export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? req.ip ?? "unknown";
  // Límite alto: la página de seguimiento sondea cada 15 s y una oficina comparte IP.
  if (!checkRateLimit(`pedido-ver:${ip}`, 300, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const token = req.nextUrl.searchParams.get("token");
  // La columna `token` es uuid: cualquier otra cosa es un enlace mal copiado.
  if (!token || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) {
    return NextResponse.json({ error: "Pedido not found" }, { status: 404 });
  }

  const db = serviceClient();
  const { data, error } = await db
    .from("pedidos")
    .select("*, clientes(nombre), formulas(nombre, slug, color_acento, imagen_url)")
    .eq("token", token)
    .neq("estado", "eliminado");
  if (error) {
    return NextResponse.json({ error: "No pudimos cargar el pedido" }, { status: 500 });
  }
  if (!data?.length) {
    return NextResponse.json({ error: "Pedido not found" }, { status: 404 });
  }

  const { data: feedback } = await db.from("feedback").select("id").eq("pedido_token", token).limit(1);

  const pedidos = data.map((row: Record<string, unknown>) => {
    const limpio: Record<string, unknown> = {};
    for (const key of PUBLIC_FIELDS) limpio[key] = row[key];
    const cliente = row.clientes as { nombre: string } | null;
    limpio.clientes = cliente ? { nombre: cliente.nombre } : null;
    return limpio;
  });

  // Qué pasó con el saldo, para que el miembro lo vea en su enlace.
  const cancelados = data.filter((p) => p.estado === "cancelado").map((p) => p.id as string);
  let saldo: string | null = null;
  if (cancelados.length) {
    const { data: movs } = await db.from("movimientos_balance")
      .select("monto, descripcion, referencia_pedido").in("referencia_pedido", cancelados);
    saldo = textoCancelacion(resumenCancelacion(movs ?? [], cancelados));
  }

  return NextResponse.json({ pedidos, hasFeedback: !!feedback?.length, saldo });
}
