import { NextRequest, NextResponse } from "next/server";
import { serviceClient } from "@/lib/supabase-service";
import { checkRateLimit } from "@/lib/rate-limit";
import { memberFromRequest } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? req.ip ?? "unknown";
  if (!checkRateLimit(`pedido:${ip}`)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  // El dueño del pedido sale del token firmado. Cualquier cliente_id del body se ignora.
  const member = memberFromRequest(req);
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
  const lineas: { formula_id: string; cantidad: number }[] = body.lineas
    ?? [{ formula_id: body.formula_id, cantidad: body.cantidad }];

  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
  if (typeof dia_entrega !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dia_entrega) || dia_entrega < hoy) {
    return NextResponse.json({ error: "Elige una fecha de entrega válida" }, { status: 400 });
  }
  if (!Array.isArray(lineas) || lineas.length === 0 || lineas.length > 20) {
    return NextResponse.json({ error: "Faltan campos requeridos" }, { status: 400 });
  }
  for (const l of lineas) {
    if (typeof l?.formula_id !== "string" || !Number.isInteger(l.cantidad) || l.cantidad < 1 || l.cantidad > 100) {
      return NextResponse.json({ error: "Fórmula o cantidad inválida" }, { status: 400 });
    }
  }

  const { data: miembro } = await supabase.from("clientes").select("activo").eq("id", cliente_id).maybeSingle();
  if (!miembro?.activo) {
    return NextResponse.json({ error: "Miembro no encontrado o inactivo" }, { status: 403 });
  }

  // Try atomic Postgres function first
  const { data, error } = await supabase.rpc("crear_pedido_atomico", {
    p_cliente_id: cliente_id,
    p_lineas: lineas.map((l) => ({ formula_id: l.formula_id, cantidad: l.cantidad })),
    p_dia_entrega: dia_entrega,
    p_capacidad_check: true,
  });

  if (error) {
    // 42883 = undefined_function: the ONLY case where it's safe to fall
    // back to the JS path, because it means the RPC genuinely isn't
    // deployed yet. Any other error means the function exists and ran —
    // falling back then would retry the write without the advisory lock
    // crear_pedido_atomico uses to serialize bookings per day, silently
    // reintroducing the capacity race this function exists to prevent.
    if (error.code === "42883") {
      console.warn("[pedido] crear_pedido_atomico no existe todavía, usando fallback JS");
      return fallbackCreatePedido(supabase, cliente_id, lineas, dia_entrega);
    }

    const msg = error.message ?? "";
    // Known business-rule errors raised deliberately by the function —
    // safe to surface as-is, the frontend matches on these substrings.
    if (msg.includes("Balance insuficiente")) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    if (msg.includes("llenarse") || msg.includes("quedan")) {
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

// Fallback for when the Postgres function hasn't been created yet
async function fallbackCreatePedido(
  supabase: any,
  cliente_id: string,
  lineas: { formula_id: string; cantidad: number }[],
  dia_entrega: string
) {
  const { data: cliente } = await supabase
    .from("clientes")
    .select("id, activo")
    .eq("id", cliente_id)
    .eq("activo", true)
    .single();

  if (!cliente) {
    return NextResponse.json({ error: "Miembro no encontrado o inactivo" }, { status: 404 });
  }

  let total = 0;
  const formulaData: { id: string; nombre: string; precio: number }[] = [];
  for (const l of lineas) {
    const { data: formula } = await supabase
      .from("formulas")
      .select("id, nombre, precio")
      .eq("id", l.formula_id)
      .single();
    if (!formula) {
      return NextResponse.json({ error: "Fórmula no encontrada" }, { status: 404 });
    }
    formulaData.push(formula);
    total += formula.precio * l.cantidad;
  }

  const { data: movimientos } = await supabase
    .from("movimientos_balance")
    .select("monto")
    .eq("cliente_id", cliente_id);

  const balance = (movimientos ?? []).reduce((s: number, m: { monto: number }) => s + m.monto, 0);

  if (balance < total) {
    return NextResponse.json(
      { error: `Balance insuficiente. Tienes $${balance} pero necesitas $${total}.` },
      { status: 400 }
    );
  }

  const { data: confRow } = await supabase
    .from("configuracion")
    .select("valor")
    .eq("clave", "capacidad_diaria")
    .single();

  if (confRow?.valor) {
    const capacidad = parseInt(confRow.valor);
    if (capacidad > 0) {
      const { data: pedidosDia } = await supabase
        .from("pedidos")
        .select("cantidad")
        .eq("dia_entrega", dia_entrega)
        .not("estado", "in", "(cancelado,eliminado)");
      const botellasUsadas = (pedidosDia ?? []).reduce((s: number, p: { cantidad: number }) => s + p.cantidad, 0);
      const nuevasBotellas = lineas.reduce((s, l) => s + l.cantidad, 0);
      if (botellasUsadas + nuevasBotellas > capacidad) {
        return NextResponse.json(
          { error: `Esta mañana acaba de llenarse. Solo quedan ${Math.max(0, capacidad - botellasUsadas)} lugares.` },
          { status: 400 }
        );
      }
    }
  }

  const dow = new Date(dia_entrega + "T12:00:00").getDay();
  const tipoPedido = dow === 0 ? "domingo" : "normal";
  const token = crypto.randomUUID();
  const pedidoIds: string[] = [];

  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i];
    const f = formulaData[i];

    const { data: pedido, error: pedidoError } = await supabase
      .from("pedidos")
      .insert({ cliente_id, formula_id: l.formula_id, cantidad: l.cantidad, dia_entrega, tipo_pedido: tipoPedido, token })
      .select("id")
      .single();

    if (pedidoError || !pedido) {
      return NextResponse.json({ error: "Error al crear la entrega" }, { status: 500 });
    }

    pedidoIds.push(pedido.id);

    await supabase.from("movimientos_balance").insert({
      cliente_id,
      tipo: "cargo",
      monto: -(f.precio * l.cantidad),
      descripcion: `Entrega: ${l.cantidad}x ${f.nombre}`,
      referencia_pedido: pedido.id,
    });
  }

  return NextResponse.json({
    ok: true,
    token,
    balance_restante: balance - total,
    pedidos: pedidoIds.map((id) => ({ pedido_id: id })),
  });
}
