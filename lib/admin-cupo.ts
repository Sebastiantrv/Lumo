import { adminDb } from "@/lib/admin-db";
import { ordenarPresentaciones, type Presentacion } from "@/lib/catalogo";

type LineaNueva = { formula_id: string; presentacion_id?: string | null; cantidad: number };

/**
 * El admin puede pasarse del cupo, pero sabiéndolo. Devuelve false si al ver el
 * aviso decide no crear el pedido.
 */
export async function confirmarCupo(dia: string, lineas: LineaNueva[], excluir: string[] = []): Promise<boolean> {
  const [conf, productos, pres, pedidos] = await Promise.all([
    adminDb.from("configuracion").select("valor").eq("clave", "capacidad_diaria"),
    adminDb.from("formulas").select("id, nombre, cupo_diario"),
    adminDb.from("presentaciones").select("*"),
    adminDb.from("pedidos").select("id, formula_id, cantidad, cupo_unitario, estado").eq("dia_entrega", dia),
  ]);
  const presentaciones = ((pres.data ?? []) as Presentacion[]).sort(ordenarPresentaciones);
  const cupoDe = (l: LineaNueva) => {
    const x = presentaciones.find((p) => p.id === l.presentacion_id)
      ?? presentaciones.find((p) => p.formula_id === l.formula_id && p.activa);
    return Number(x?.cupo ?? 1) * l.cantidad;
  };
  const usados = ((pedidos.data ?? []) as { id: string; formula_id: string; cantidad: number; cupo_unitario: number; estado: string }[])
    .filter((p) => p.estado !== "cancelado" && p.estado !== "eliminado" && !excluir.includes(p.id));
  const suma = (filtro: (formulaId: string) => boolean) =>
    usados.filter((p) => filtro(p.formula_id)).reduce((s, p) => s + p.cantidad * Number(p.cupo_unitario), 0)
    + lineas.filter((l) => filtro(l.formula_id)).reduce((s, l) => s + cupoDe(l), 0);

  const avisos: string[] = [];
  const capacidad = Number((conf.data?.[0] as { valor: string } | undefined)?.valor ?? 0);
  const total = suma(() => true);
  if (capacidad > 0 && total > capacidad) avisos.push(`El día quedaría en ${total} de ${capacidad} lugares.`);
  for (const f of (productos.data ?? []) as { id: string; nombre: string; cupo_diario: number | null }[]) {
    if (!f.cupo_diario || !lineas.some((l) => l.formula_id === f.id)) continue;
    const suyo = suma((id) => id === f.id);
    if (suyo > f.cupo_diario) avisos.push(`${f.nombre} quedaría en ${suyo} de ${f.cupo_diario}.`);
  }
  return avisos.length === 0 || window.confirm(`Te pasas del cupo.\n\n${avisos.join("\n")}\n\n¿Guardar de todos modos?`);
}
