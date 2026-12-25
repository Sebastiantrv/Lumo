"use client";

import { useEffect, useState } from "react";
import Hoja, { campo } from "@/components/admin/Hoja";
import { adminDb } from "@/lib/admin-db";
import { adminWrite } from "@/lib/admin-api";
import { confirmarCupo } from "@/lib/admin-cupo";
import { getTipoPedido } from "@/lib/dates";
import { ordenarPresentaciones, type Presentacion } from "@/lib/catalogo";

type Pedido = {
  id: string; formula_id: string; presentacion_id: string | null; cantidad: number; dia_entrega: string;
  notas: string | null; precio_unitario: number | null; es_regalo: boolean | null; descuento: number | null; cobrar: boolean;
};
type Producto = { id: string; nombre: string };

/** Cambia una línea de pedido; la base ajusta el cobro sola. */
export default function EditarPedido({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const [original, setOriginal] = useState<Pedido | null>(null);
  const [form, setForm] = useState<Pedido | null>(null);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [presentaciones, setPresentaciones] = useState<Presentacion[]>([]);
  const [cobrado, setCobrado] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      adminDb.from("pedidos").select("*").eq("id", id),
      adminDb.from("formulas").select("id, nombre").order("nombre"),
      adminDb.from("presentaciones").select("*"),
      adminDb.from("movimientos_balance").select("monto").eq("referencia_pedido", id),
    ]).then(([p, f, pr, m]) => {
      const pedido = (p.data?.[0] ?? null) as Pedido | null;
      setOriginal(pedido);
      setForm(pedido);
      setProductos((f.data ?? []) as Producto[]);
      setPresentaciones(((pr.data ?? []) as Presentacion[]).sort(ordenarPresentaciones));
      setCobrado(-(m.data ?? []).reduce((s, x) => s + Number(x.monto), 0));
    });
  }, [id]);

  if (!form || !original) return <Hoja titulo="Editar pedido" onClose={onClose}><p /></Hoja>;

  const tamanos = presentaciones.filter((x) => x.formula_id === form.formula_id && (x.activa || x.id === original.presentacion_id));
  const elegido = tamanos.find((x) => x.id === form.presentacion_id);
  const cambioTamano = form.formula_id !== original.formula_id || form.presentacion_id !== original.presentacion_id;
  const precio = Number(cambioTamano ? elegido?.precio ?? 0 : original.precio_unitario ?? 0);
  const objetivo = form.es_regalo ? 0 : Math.round(precio * form.cantidad * (100 - Number(form.descuento ?? 0))) / 100;
  const diferencia = objetivo - cobrado;

  function cambiarProducto(formula_id: string) {
    const lista = presentaciones.filter((x) => x.formula_id === formula_id && x.activa);
    const mismoNombre = lista.find((x) => x.nombre === presentaciones.find((y) => y.id === form!.presentacion_id)?.nombre);
    setForm({ ...form!, formula_id, presentacion_id: (mismoNombre ?? lista[0])?.id ?? null });
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!form || !original) return;
    const payload: Record<string, unknown> = {};
    if (cambioTamano) { payload.formula_id = form.formula_id; payload.presentacion_id = form.presentacion_id; }
    if (form.cantidad !== original.cantidad) payload.cantidad = form.cantidad;
    if (form.dia_entrega !== original.dia_entrega) { payload.dia_entrega = form.dia_entrega; payload.tipo_pedido = getTipoPedido(form.dia_entrega); }
    if ((form.notas ?? "") !== (original.notas ?? "")) payload.notas = form.notas?.trim() || null;
    if (Object.keys(payload).length === 0) return onClose();

    setSaving(true);
    const afectaCupo = cambioTamano || "cantidad" in payload || "dia_entrega" in payload;
    if (afectaCupo && !(await confirmarCupo(form.dia_entrega, [{ formula_id: form.formula_id, presentacion_id: form.presentacion_id, cantidad: form.cantidad }], [form.id]))) {
      setSaving(false);
      return;
    }
    const res = await adminWrite("pedidos", "update", payload, [{ column: "id", value: form.id }]);
    setSaving(false);
    if (!res.ok) return;
    onDone();
    onClose();
  }

  const etiqueta = "font-inter text-[0.65rem] uppercase tracking-widest block mb-1.5";

  return (
    <Hoja titulo="Editar pedido" onClose={onClose}>
      <form onSubmit={guardar} className="flex flex-col gap-3">
        <label><span className={etiqueta} style={{ color: "#8A8A8A" }}>Producto</span>
          <select value={form.formula_id} onChange={(e) => cambiarProducto(e.target.value)} style={campo}>
            {productos.map((p) => <option key={p.id} value={p.id} style={{ background: "#1a1a1a" }}>{p.nombre}</option>)}
          </select>
        </label>
        <label><span className={etiqueta} style={{ color: "#8A8A8A" }}>Tamaño</span>
          <select value={form.presentacion_id ?? ""} onChange={(e) => setForm({ ...form, presentacion_id: e.target.value })} style={campo}>
            {tamanos.map((x) => <option key={x.id} value={x.id} style={{ background: "#1a1a1a" }}>{x.nombre} · ${x.precio}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label><span className={etiqueta} style={{ color: "#8A8A8A" }}>Cantidad</span>
            <input type="number" min={1} max={100} required value={form.cantidad || ""} onChange={(e) => setForm({ ...form, cantidad: parseInt(e.target.value) || 0 })} style={campo} />
          </label>
          <label><span className={etiqueta} style={{ color: "#8A8A8A" }}>Entrega</span>
            <input type="date" required value={form.dia_entrega} onChange={(e) => setForm({ ...form, dia_entrega: e.target.value })} style={campo} />
          </label>
        </div>
        <label><span className={etiqueta} style={{ color: "#8A8A8A" }}>Notas</span>
          <input value={form.notas ?? ""} onChange={(e) => setForm({ ...form, notas: e.target.value })} maxLength={200} style={campo} />
        </label>

        {original.cobrar && (
          <p className="font-inter text-xs" style={{ color: diferencia > 0 ? "#E6A800" : diferencia < 0 ? "#6DBF67" : "#8A8A8A" }}>
            {diferencia > 0 ? `Se cobrarán $${diferencia} más de su saldo.` : diferencia < 0 ? `Se devolverán $${-diferencia} a su saldo.` : "Su saldo no cambia."}
          </p>
        )}
        <button type="submit" disabled={saving || form.cantidad < 1 || !form.presentacion_id}
          className="rounded-full py-3 font-inter text-sm font-semibold disabled:opacity-40" style={{ background: "#F5F0E8", color: "#111" }}>
          {saving ? "Guardando…" : "Guardar cambios"}
        </button>
      </form>
    </Hoja>
  );
}
