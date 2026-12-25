/** Tipos y utilidades del catálogo, seguros para usar en el navegador. */

export type Presentacion = {
  id: string;
  formula_id: string;
  nombre: string;
  ml: number | null;
  precio: number;
  /** Lugares del cupo diario que ocupa cada pieza. */
  cupo: number;
  /** Proporción de la receta: 1 = receta completa. */
  factor_receta: number;
  activa: boolean;
  orden: number;
};

export type EstadoProducto = "disponible" | "agotado" | "oculto";

export type Producto = {
  id: string;
  nombre: string;
  slug: string;
  color_acento: string;
  subtitulo: string | null;
  descripcion: string | null;
  imagen_url: string | null;
  estado: EstadoProducto;
  orden: number;
  cupo_diario: number | null;
  ingredientes: string[];
  presentaciones: Presentacion[];
};

/** Mismo criterio que la base para elegir la presentación por defecto. */
export function ordenarPresentaciones(a: Presentacion, b: Presentacion) {
  return a.orden - b.orden || Number(b.precio) - Number(a.precio);
}

/** "Verde Fresco · Shot 60 ml" */
export function nombreLinea(nombre: string | null | undefined, presentacion?: string | null) {
  const base = nombre ?? "Producto";
  return presentacion ? `${base} · ${presentacion}` : base;
}
