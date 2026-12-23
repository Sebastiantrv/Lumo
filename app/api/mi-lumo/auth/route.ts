import { NextRequest, NextResponse } from "next/server";
import { serviceClient } from "@/lib/supabase-service";
import { checkRateLimit } from "@/lib/rate-limit";
import { createSessionToken } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? req.ip ?? "unknown";
  if (!checkRateLimit(`auth:${ip}`)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const supabase = serviceClient();

  const { codigo, telefono } = (await req.json().catch(() => null)) ?? {};

  if (typeof codigo !== "string" || typeof telefono !== "string" || !codigo || !telefono) {
    return NextResponse.json({ error: "Código y WhatsApp son requeridos" }, { status: 400 });
  }

  const codigoFull = codigo.startsWith("LM-") ? codigo : `LM-${codigo}`;

  const { data, error } = await supabase
    .from("clientes")
    .select("id, nombre, codigo_miembro, telefono, email, empresa, restricciones, notas, activo, created_at")
    .eq("codigo_miembro", codigoFull)
    .eq("activo", true)
    .limit(1);

  if (error || !data?.length) {
    return NextResponse.json({ error: "No encontramos una membresía con esos datos." }, { status: 404 });
  }

  const cliente = data[0];
  const telefonoClean = telefono.replace(/\D/g, "");
  const clienteTelClean = (cliente.telefono ?? "").replace(/\D/g, "");

  // Comparamos solo los últimos 10 dígitos para tolerar diferencias de
  // lada/país (+52 vs. nacional), pero exigimos que AMBOS números tengan al
  // menos 10 dígitos antes de comparar. Sin ese mínimo, un teléfono de 1-2
  // dígitos hacía `endsWith` trivialmente verdadero contra cualquier cliente
  // cuyo número terminara igual — bypass total de login con solo el código.
  const MIN_PHONE_DIGITS = 10;
  const telefonosCoinciden =
    clienteTelClean.length >= MIN_PHONE_DIGITS &&
    telefonoClean.length >= MIN_PHONE_DIGITS &&
    clienteTelClean.slice(-10) === telefonoClean.slice(-10);

  if (!telefonosCoinciden) {
    return NextResponse.json({ error: "No encontramos una membresía con esos datos." }, { status: 404 });
  }

  return NextResponse.json({
    ok: true,
    miembro: cliente,
    // Signed separately from `cliente` — the frontend stores only this,
    // never the raw client object, so localStorage can't be hand-edited
    // into a session for a different cliente_id.
    session_token: createSessionToken(cliente.id),
  });
}
