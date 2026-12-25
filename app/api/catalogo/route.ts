import { NextResponse } from "next/server";
import { getCatalogo } from "@/lib/catalogo-server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ productos: await getCatalogo() });
  } catch (error) {
    console.error("[catalogo]", error);
    return NextResponse.json({ error: "No pudimos cargar el catálogo" }, { status: 500 });
  }
}
