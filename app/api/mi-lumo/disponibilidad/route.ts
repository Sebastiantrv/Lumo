import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { memberFromRequest } from "@/lib/member-auth";
import { serviceClient } from "@/lib/supabase-service";

export const dynamic = "force-dynamic";

/** Botellas ya reservadas por día. Solo totales: nunca de quién son. */
export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? req.ip ?? "unknown";
  if (!checkRateLimit(`disponibilidad:${ip}`, 60, 60_000)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  if (!memberFromRequest(req)) {
    return NextResponse.json({ error: "Sesión inválida o expirada" }, { status: 401 });
  }

  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
  const { data, error } = await serviceClient()
    .from("pedidos")
    .select("dia_entrega, cantidad")
    .gte("dia_entrega", hoy)
    .not("estado", "in", "(cancelado,eliminado)");
  if (error) {
    return NextResponse.json({ error: "No pudimos consultar la disponibilidad" }, { status: 500 });
  }

  const porDia: Record<string, number> = {};
  for (const p of data ?? []) porDia[p.dia_entrega] = (porDia[p.dia_entrega] ?? 0) + p.cantidad;
  return NextResponse.json({ porDia });
}
