import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { supabaseUrl } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const READABLE_TABLES = new Set([
  "clientes", "pedidos", "movimientos_balance", "ajustes_pedido",
  "formulas", "presentaciones", "recetas", "ingredientes", "feedback", "configuracion",
]);

/** Proxy de SOLO LECTURA hacia PostgREST para el panel admin. */
async function proxy(req: NextRequest, { params }: { params: { table: string } }) {
  if (!(await isAdmin(req))) {
    return NextResponse.json({ message: "No autorizado" }, { status: 401 });
  }
  if (!READABLE_TABLES.has(params.table)) {
    return NextResponse.json({ message: "Tabla no permitida" }, { status: 404 });
  }
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    return NextResponse.json({ message: "Falta SUPABASE_SERVICE_ROLE_KEY" }, { status: 500 });
  }

  const headers = new Headers({ apikey: key, Authorization: `Bearer ${key}` });
  for (const name of ["accept", "prefer", "range", "range-unit"]) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }

  const upstream = await fetch(`${supabaseUrl}/rest/v1/${params.table}${req.nextUrl.search}`, {
    method: req.method,
    headers,
    cache: "no-store",
  });

  const out = new Headers({ "cache-control": "private, no-store" });
  for (const name of ["content-type", "content-range"]) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  return new NextResponse(req.method === "HEAD" ? null : upstream.body, {
    status: upstream.status,
    headers: out,
  });
}

export { proxy as GET, proxy as HEAD };
