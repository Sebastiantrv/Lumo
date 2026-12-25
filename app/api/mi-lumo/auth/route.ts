import { NextRequest, NextResponse } from "next/server";
import { serviceClient } from "@/lib/supabase-service";
import { checkRateLimit } from "@/lib/rate-limit";
import { createDeviceToken, createSessionToken, hashClave, isTrustedDevice } from "@/lib/session";

export const dynamic = "force-dynamic";

const NO_ENCONTRADO = "No encontramos una membresía con esos datos.";
const BLOQUEADO = "Demasiados intentos. Espera un momento o escríbenos por WhatsApp.";
// Se comparan los últimos 10 dígitos para tolerar la lada (+52); menos de 10 no cuenta.
const ultimos10 = (v: string) => v.replace(/\D/g, "").slice(-10);

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? req.ip ?? "unknown";
  if (!checkRateLimit(`auth:${ip}`, 8)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const { codigo, telefono, clave, dispositivo } = (await req.json().catch(() => null)) ?? {};
  if (typeof codigo !== "string" || typeof telefono !== "string" || !codigo || !telefono) {
    return NextResponse.json({ error: "Código y WhatsApp son requeridos" }, { status: 400 });
  }
  const codigoFull = codigo.startsWith("LM-") ? codigo : `LM-${codigo}`;
  const tel = ultimos10(telefono);

  const db = serviceClient();
  const { data, error } = await db
    .from("clientes")
    .select("id, nombre, codigo_miembro, telefono, email, empresa, restricciones, notas, activo, created_at, acceso_version")
    .eq("activo", true);
  if (error) {
    return NextResponse.json({ error: "No pudimos verificar tus datos. Intenta de nuevo." }, { status: 500 });
  }

  // Se busca por teléfono para poder contar los códigos equivocados contra ese miembro.
  const delTelefono = tel.length === 10 ? (data ?? []).filter((c) => ultimos10(c.telefono ?? "") === tel) : [];
  if (!delTelefono.length) {
    return NextResponse.json({ error: NO_ENCONTRADO }, { status: 404 });
  }
  const cliente = delTelefono.find((c) => c.codigo_miembro === codigoFull);

  const intento = await db.rpc("acceso_registrar", { p_cliente: (cliente ?? delTelefono[0]).id, p_ok: !!cliente });
  if (intento.error) {
    console.error("[auth]", intento.error.message);
    return NextResponse.json({ error: "No pudimos verificar tus datos. Intenta de nuevo." }, { status: 500 });
  }
  if (intento.data === "bloqueado") return NextResponse.json({ error: BLOQUEADO }, { status: 429 });
  if (!cliente || intento.data !== "ok") return NextResponse.json({ error: NO_ENCONTRADO }, { status: 404 });

  const { data: conf } = await db.from("configuracion").select("valor").eq("clave", "acceso_segundo_paso").maybeSingle();
  if (conf?.valor === "si" && !isTrustedDevice(dispositivo, cliente.id, cliente.acceso_version)) {
    if (typeof clave !== "string" || !clave) {
      return NextResponse.json({ requiere_clave: true });
    }
    const usada = await db.rpc("acceso_usar_clave", { p_cliente: cliente.id, p_hash: hashClave(cliente.id, clave.trim()) });
    if (usada.data !== true) {
      return NextResponse.json({ error: "Esa clave no es válida o ya venció. Pide una nueva." }, { status: 401 });
    }
  }

  const { acceso_version, ...miembro } = cliente;
  return NextResponse.json({
    ok: true,
    miembro,
    // Signed separately from `cliente` — the frontend stores only this,
    // never the raw client object, so localStorage can't be hand-edited
    // into a session for a different cliente_id.
    session_token: createSessionToken(cliente.id, acceso_version),
    dispositivo: createDeviceToken(cliente.id, acceso_version),
  });
}
