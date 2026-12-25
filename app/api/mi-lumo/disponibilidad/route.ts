import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { memberFromRequest } from "@/lib/member-auth";
import { serviceClient } from "@/lib/supabase-service";

export const dynamic = "force-dynamic";

/** Cupo ya reservado por día, total y por producto. Nunca de quién es. */
export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? req.ip ?? "unknown";
  if (!checkRateLimit(`disponibilidad:${ip}`, 60, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  if (!(await memberFromRequest(req))) {
    return NextResponse.json({ error: "Sesión inválida o expirada" }, { status: 401 });
  }

  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
  const { data, error } = await serviceClient()
    .from("pedidos")
    .select("dia_entrega, formula_id, cantidad, cupo_unitario")
    .gte("dia_entrega", hoy)
    .not("estado", "in", "(cancelado,eliminado)");
  if (error) {
    return NextResponse.json({ error: "No pudimos consultar la disponibilidad" }, { status: 500 });
  }

  const porDia: Record<string, number> = {};
  const porDiaProducto: Record<string, Record<string, number>> = {};
  for (const p of data ?? []) {
    const lugares = p.cantidad * Number(p.cupo_unitario ?? 1);
    porDia[p.dia_entrega] = (porDia[p.dia_entrega] ?? 0) + lugares;
    if (p.formula_id) {
      const dia = (porDiaProducto[p.dia_entrega] ??= {});
      dia[p.formula_id] = (dia[p.formula_id] ?? 0) + lugares;
    }
  }
  return NextResponse.json({ porDia, porDiaProducto });
}
