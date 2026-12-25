import { randomInt } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { hashClave } from "@/lib/session";
import { serviceClient } from "@/lib/supabase-service";

export const dynamic = "force-dynamic";

/** Clave de activación, cierre de sesiones y desbloqueo de un miembro. */
export async function POST(req: NextRequest) {
  if (!(await isAdmin(req))) {
    return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
  }
  const { cliente_id, accion } = (await req.json().catch(() => null)) ?? {};
  if (typeof cliente_id !== "string" || !["clave", "cerrar", "desbloquear"].includes(accion)) {
    return NextResponse.json({ ok: false, error: "Solicitud inválida" }, { status: 400 });
  }

  const db = serviceClient();
  const desbloqueo = { intentos_fallidos: 0, bloqueado_hasta: null };
  let clave: string | undefined;
  let cambios: Record<string, unknown> = desbloqueo;

  if (accion === "clave") {
    // Se guarda solo la huella: la clave se muestra una vez y nada más.
    clave = String(randomInt(0, 1_000_000)).padStart(6, "0");
    cambios = {
      ...desbloqueo,
      activacion_hash: hashClave(cliente_id, clave),
      activacion_expira: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      activacion_intentos: 0,
    };
  } else if (accion === "cerrar") {
    const { data } = await db.from("clientes").select("acceso_version").eq("id", cliente_id).maybeSingle();
    if (!data) return NextResponse.json({ ok: false, error: "Miembro no encontrado" }, { status: 404 });
    cambios = { acceso_version: data.acceso_version + 1, activacion_hash: null };
  }

  const { error } = await db.from("clientes").update(cambios).eq("id", cliente_id);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, clave });
}
