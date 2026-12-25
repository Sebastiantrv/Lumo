import { NextRequest, NextResponse } from "next/server";
import { serviceClient } from "@/lib/supabase-service";
import { checkRateLimit } from "@/lib/rate-limit";
import { memberFromRequest } from "@/lib/member-auth";
import { fetchConfig, formatHoraLimite } from "@/lib/config";
import { entregaAbierta } from "@/lib/dates";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? req.ip ?? "unknown";
  if (!checkRateLimit(`pedido:${ip}`)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  // El dueño del pedido sale del token firmado. Cualquier cliente_id del body se ignora.
  const member = await memberFromRequest(req);
  if (!member) {
    return NextResponse.json({ error: "Tu sesión expiró. Ingresa nuevamente." }, { status: 401 });
  }

  const supabase = serviceClient();

  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: "Faltan campos requeridos" }, { status: 400 });
  }

  // Support both single-formula (legacy) and multi-formula (new)
  const cliente_id = member.clienteId;
  const dia_entrega = body.dia_entrega;
  const lineas: { formula_id: string; presentacion_id?: string; cantidad: number }[] = body.lineas
    ?? [{ formula_id: body.formula_id, cantidad: body.cantidad }];

  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
  if (typeof dia_entrega !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dia_entrega) || dia_entrega < hoy) {
    return NextResponse.json({ error: "Elige una fecha de entrega válida" }, { status: 400 });
  }
  if (!Array.isArray(lineas) || lineas.length === 0 || lineas.length > 20) {
    return NextResponse.json({ error: "Faltan campos requeridos" }, { status: 400 });
  }
  for (const l of lineas) {
    if (typeof l?.formula_id !== "string" || !Number.isInteger(l.cantidad) || l.cantidad < 1 || l.cantidad > 100
      || (l.presentacion_id !== undefined && typeof l.presentacion_id !== "string")) {
      return NextResponse.json({ error: "Fórmula o cantidad inválida" }, { status: 400 });
    }
  }

  const { data: miembro } = await supabase.from("clientes").select("activo").eq("id", cliente_id).maybeSingle();
  if (!miembro?.activo) {
    return NextResponse.json({ error: "Miembro no encontrado o inactivo" }, { status: 403 });
  }

  const config = await fetchConfig();
  if (!entregaAbierta(dia_entrega, config.diasEntrega, config.horaLimiteCambios)) {
    return NextResponse.json(
      { error: `Ese día ya no está disponible. Las reservas cierran a las ${formatHoraLimite(config.horaLimiteCambios)} del día anterior.` },
      { status: 400 }
    );
  }

  // Try atomic Postgres function first
  const { data, error } = await supabase.rpc("crear_pedido_atomico", {
    p_cliente_id: cliente_id,
    p_lineas: lineas.map((l) => ({ formula_id: l.formula_id, presentacion_id: l.presentacion_id, cantidad: l.cantidad })),
    p_dia_entrega: dia_entrega,
    p_capacidad_check: true,
  });

  if (error) {
    const msg = error.message ?? "";
    // Known business-rule errors raised deliberately by the function —
    // safe to surface as-is, the frontend matches on these substrings.
    if (msg.includes("Balance insuficiente")) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    if (msg.includes("llenarse") || msg.includes("quedan") || msg.includes("disponible")) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    if (msg.includes("no encontrad") || msg.includes("inactivo")) {
      return NextResponse.json({ error: msg }, { status: 404 });
    }

    // Anything else is unexpected — log the detail server-side for
    // debugging, but never leak it to the client, and never fall back.
    console.error("[pedido] crear_pedido_atomico failed", {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
      cliente_id,
      dia_entrega,
    });
    return NextResponse.json(
      { error: "No pudimos confirmar tu pedido en este momento. Intenta nuevamente." },
      { status: 500 }
    );
  }

  return NextResponse.json(data);
}
