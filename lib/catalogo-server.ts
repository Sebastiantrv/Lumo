import { serviceClient } from "@/lib/supabase-service";
import { ordenarPresentaciones, type Presentacion, type Producto } from "@/lib/catalogo";

/**
 * Catálogo que puede ver el público: productos no ocultos con sus
 * presentaciones activas. De la receta salen solo nombres, nunca gramajes.
 */
export async function getCatalogo(): Promise<Producto[]> {
  const db = serviceClient();
  const [productos, presentaciones, recetas] = await Promise.all([
    db.from("formulas")
      .select("id, nombre, slug, color_acento, subtitulo, descripcion, imagen_url, estado, orden, cupo_diario")
      .neq("estado", "oculto")
      .order("orden")
      .order("nombre"),
    db.from("presentaciones").select("*").eq("activa", true),
    db.from("recetas").select("formula_id, gramos, ingredientes(nombre)").order("gramos", { ascending: false }),
  ]);
  const error = productos.error ?? presentaciones.error ?? recetas.error;
  if (error) throw new Error(error.message);

  return (productos.data ?? [])
    .map((p) => ({
      ...p,
      presentaciones: ((presentaciones.data ?? []) as Presentacion[])
        .filter((x) => x.formula_id === p.id)
        .sort(ordenarPresentaciones),
      ingredientes: (recetas.data ?? [])
        .filter((r) => r.formula_id === p.id)
        .map((r) => (r.ingredientes as unknown as { nombre: string } | null)?.nombre)
        .filter((n): n is string => !!n),
    }))
    // Sin un precio activo no hay nada que ofrecer.
    .filter((p) => p.presentaciones.length > 0) as Producto[];
}
