import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { serviceClient } from "@/lib/supabase-service";

export const dynamic = "force-dynamic";

const MAX_BYTES = 4 * 1024 * 1024;

/** El tipo sale del contenido, no de lo que diga el navegador. */
function tipoDeImagen(b: Uint8Array): { ext: string; mime: string } | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: "png", mime: "image/png" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  const ascii = (i: number, t: string) => t.split("").every((c, j) => b[i + j] === c.charCodeAt(0));
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return { ext: "webp", mime: "image/webp" };
  return null;
}

/** Sube la foto de un producto y devuelve su URL pública. */
export async function POST(req: NextRequest) {
  if (!(await isAdmin(req))) {
    return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
  }
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof Blob) || file.size === 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ ok: false, error: "La foto debe pesar menos de 4 MB" }, { status: 400 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const tipo = tipoDeImagen(bytes);
  if (!tipo) {
    return NextResponse.json({ ok: false, error: "Usa una foto PNG, JPG o WebP" }, { status: 400 });
  }

  const storage = serviceClient().storage.from("productos");
  const path = `${crypto.randomUUID()}.${tipo.ext}`;
  const { error } = await storage.upload(path, bytes, { contentType: tipo.mime, cacheControl: "31536000" });
  if (error) {
    console.error("[upload]", error.message);
    return NextResponse.json({ ok: false, error: "No se pudo guardar la foto" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, url: storage.getPublicUrl(path).data.publicUrl });
}
