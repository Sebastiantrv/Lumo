import { getCatalogo } from "@/lib/catalogo-server";
import { NextRequest, NextResponse } from "next/server";
import { serviceClient } from "@/lib/supabase-service";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

function generarCodigoMiembro(): string {
  const num = Math.floor(Math.random() * 900) + 100;
  return `LM-${num}`;
}

export async function POST(req: NextRequest) {
  const supabase = serviceClient();
  const ip = req.headers.get("x-forwarded-for") ?? req.ip ?? "unknown";
  if (!checkRateLimit(`piloto:${ip}`)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }

  const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

  const nombre = texto(body.nombre, 80);
  if (!nombre) {
    return NextResponse.json({ error: "Escribe tu nombre." }, { status: 400 });
  }

  // Mi LUMO exige 10 dígitos para entrar: con menos, la membresía quedaría inservible.
  const whatsapp = texto(body.whatsapp, 25);
  const digitos = whatsapp.replace(/\D/g, "");
  if (!/^[\d\s+()-]+$/.test(whatsapp) || digitos.length < 10 || digitos.length > 15) {
    return NextResponse.json({ error: "Escribe tu WhatsApp a 10 dígitos." }, { status: 400 });
  }

  const area = texto(body.area, 100);
  const formula = texto(body.formula, 40);
  const evitar = texto(body.restricciones, 300);

  try {
    const restricciones = evitar && evitar !== "Ninguno" ? evitar : null;
    const notasPartes = [
      area ? `Empresa: ${area}` : null,
      formula ? `Fórmula preferida: ${formula}` : null,
    ].filter(Boolean);

    const { data: existentes, error: lecturaError } = await supabase
      .from("clientes")
      .select("codigo_miembro, telefono");
    if (lecturaError) {
      console.error("Supabase error:", lecturaError.message);
      return NextResponse.json({ error: "No pudimos completar tu registro. Intenta de nuevo." }, { status: 500 });
    }

    // Un registro por número: evita repetir el alta para juntar Balance de cortesía.
    const ultimos10 = digitos.slice(-10);
    if ((existentes ?? []).some((c) => (c.telefono ?? "").replace(/\D/g, "").slice(-10) === ultimos10)) {
      return NextResponse.json(
        { error: "No pudimos registrar ese número. Si ya eres miembro, escríbenos por WhatsApp." },
        { status: 409 }
      );
    }

    const usedCodes = new Set((existentes ?? []).map((c) => c.codigo_miembro).filter(Boolean));
    let codigo = generarCodigoMiembro();
    let attempts = 0;
    while (usedCodes.has(codigo) && attempts < 50) { codigo = generarCodigoMiembro(); attempts++; }

    const { data: clienteRow, error: sbError } = await supabase.from("clientes").insert({
      nombre,
      telefono: whatsapp,
      restricciones,
      notas: notasPartes.length > 0 ? notasPartes.join(" | ") : null,
      empresa: area || null,
      activo: true,
      codigo_miembro: codigo,
      categoria: area ? "empresa" : "amigo",
    }).select("id").single();

    if (sbError || !clienteRow) {
      console.error("Supabase error:", sbError?.message);
      return NextResponse.json({ error: "Failed to save client" }, { status: 500 });
    }

    // Tres piezas de la presentación principal, en promedio.
    const catalogo = await getCatalogo().catch(() => []);
    const precios = catalogo.map((p) => Number(p.presentaciones[0].precio)).filter((p) => p > 0);
    const avgPrecio = precios.length > 0 ? precios.reduce((a, b) => a + b, 0) / precios.length : 85;
    const welcomeBalance = Math.round(avgPrecio * 3);

    await supabase.from("movimientos_balance").insert({
      cliente_id: clienteRow.id,
      tipo: "recarga",
      monto: welcomeBalance,
      descripcion: "Balance LUMO de cortesía",
      origen: "regalo",
      mensaje: "Te damos la bienvenida a LUMO. Este saldo va por nuestra cuenta.",
      aviso_pendiente: true,
    });

    // Airtable backup
    const token  = process.env.AIRTABLE_TOKEN;
    const baseId = process.env.AIRTABLE_BASE_ID;
    const table  = process.env.AIRTABLE_TABLE ?? "Piloto";

    if (token && baseId) {
      const res = await fetch(`https://api.airtable.com/v0/${baseId}/${encodeURIComponent(table)}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: {
            nombre,
            whatsapp,
            empresa:       area,
            formula,
            preferencia:   texto(body.preferencia, 40),
            restricciones: evitar,
            timestamp:     texto(body.timestamp, 60) || new Date().toISOString(),
          },
        }),
      });
      if (!res.ok) console.error("Airtable error:", await res.text());
    }

    return NextResponse.json({ ok: true, codigo_miembro: codigo });
  } catch (err) {
    console.error("Unexpected piloto error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
