"use client";

import { useEffect, useState } from "react";
import { adminDb as supabase } from "@/lib/admin-db";
import { adminWrite } from "@/lib/admin-api";

type Formula = { id: string; nombre: string; slug: string; color_acento: string; precio: number };

type Movimiento = { monto: number; origen: string | null; metodo_pago: string | null; tipo: string; created_at: string };

type Pedido = {
  id: string;
  cantidad: number;
  estado: string;
  dia_entrega: string;
  tipo_pedido: string | null;
  es_regalo: boolean;
  descuento: number;
  formula_id: string;
  precio_unitario: number | null;
  clientes: { nombre: string } | null;
  formulas: { nombre: string; color_acento: string; precio: number } | null;
};

function getWeekRange(offset = 0) {
  const now = new Date();
  const day = now.getDay();
  const monday = new Date(now);
  monday.setDate(now.getDate() - day + 1 + offset * 7);
  const saturday = new Date(monday);
  saturday.setDate(monday.getDate() + 5);
  return {
    inicio: monday.toISOString().split("T")[0],
    fin: saturday.toISOString().split("T")[0],
    label: `${monday.toLocaleDateString("es-MX", { day: "numeric", month: "short" })} – ${saturday.toLocaleDateString("es-MX", { day: "numeric", month: "short" })}`,
  };
}

function precioFinal(p: Pedido): number {
  if (p.es_regalo) return 0;
  const unitario = p.precio_unitario ?? p.formulas?.precio ?? 0;
  return unitario * p.cantidad * (1 - (p.descuento ?? 0) / 100);
}

export default function FinanzasPage() {
  const [formulas, setFormulas] = useState<Formula[]>([]);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [movimientos, setMovimientos] = useState<Movimiento[]>([]);
  const [weekOffset, setWeekOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [savingPrecio, setSavingPrecio] = useState<string | null>(null);
  const [savedPrecio, setSavedPrecio] = useState<string | null>(null);

  const { inicio, fin, label } = getWeekRange(weekOffset);

  async function load() {
    setLoading(true);
    const [{ data: f }, { data: p }, { data: m }] = await Promise.all([
      supabase.from("formulas").select("*").order("nombre"),
      supabase
        .from("pedidos")
        .select("*, clientes(nombre), formulas(nombre, color_acento, precio)")
        .gte("dia_entrega", inicio)
        .lte("dia_entrega", fin)
        // Igual que en /admin/hoy: cancelado/eliminado no cuentan como
        // producción ni como ingreso real.
        .neq("estado", "cancelado")
        .neq("estado", "eliminado")
        .order("dia_entrega"),
      supabase.from("movimientos_balance").select("monto, origen, metodo_pago, tipo, created_at"),
    ]);
    setFormulas(f ?? []);
    setPedidos(p ?? []);
    setMovimientos((m ?? []) as Movimiento[]);
    setLoading(false);
  }

  useEffect(() => { load(); }, [weekOffset]);

  async function updatePrecio(formulaId: string, precio: number) {
    setSavingPrecio(formulaId);
    await adminWrite("formulas", "update", { precio }, [{ column: "id", value: formulaId }]);
    setFormulas((prev) => prev.map((f) => f.id === formulaId ? { ...f, precio } : f));
    setSavingPrecio(null);
    setSavedPrecio(formulaId);
    setTimeout(() => setSavedPrecio(null), 2000);
  }

  async function toggleRegalo(pedidoId: string, actual: boolean) {
    // Marcar o quitar "regalo" devuelve o cobra el saldo; se recarga para reflejarlo.
    await adminWrite("pedidos", "update", { es_regalo: !actual }, [{ column: "id", value: pedidoId }]);
    await load();
  }

  async function updateDescuento(pedidoId: string, descuento: number) {
    if (pedidos.find((p) => p.id === pedidoId)?.descuento === descuento) return;
    await adminWrite("pedidos", "update", { descuento }, [{ column: "id", value: pedidoId }]);
    await load();
  }

  // Semana completa en hora de CDMX (lunes 00:00 a lunes 00:00).
  const desde = new Date(`${inicio}T00:00:00-06:00`).getTime();
  const hasta = desde + 7 * 24 * 60 * 60 * 1000;
  const recargas = movimientos.filter((m) => {
    const t = new Date(m.created_at).getTime();
    return m.tipo === "recarga" && t >= desde && t < hasta;
  });
  const suma = (lista: Movimiento[]) => lista.reduce((s, m) => s + Number(m.monto), 0);
  const pagos = recargas.filter((m) => m.origen === "pago");
  const regalado = suma(recargas.filter((m) => m.origen === "regalo"));
  const saldoPorEntregar = suma(movimientos);

  const pedidosActivos = pedidos;
  const ingresoTotal = pedidosActivos.reduce((s, p) => s + precioFinal(p), 0);
  const pedidosConIngreso = pedidosActivos.filter((p) => !p.es_regalo);
  const regalos = pedidosActivos.filter((p) => p.es_regalo).length;
  const botellasTotales = pedidosActivos.reduce((s, p) => s + p.cantidad, 0);

  const porFormula = formulas.map((f) => {
    const ps = pedidosActivos.filter((p) => p.formula_id === f.id);
    const botellas = ps.reduce((s, p) => s + p.cantidad, 0);
    const ingreso = ps.reduce((s, p) => s + precioFinal(p), 0);
    return { ...f, botellas, ingreso };
  }).filter((f) => f.botellas > 0);

  return (
    <div className="max-w-3xl">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <p className="font-inter text-xs uppercase tracking-widest mb-1" style={{ color: "#4A5E3A" }}>Finanzas</p>
          <h1 className="font-cormorant font-light text-[#F5F0E8]" style={{ fontSize: "2rem" }}>
            ${ingresoTotal.toLocaleString("es-MX", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
            <span className="font-inter text-sm ml-2" style={{ color: "#555" }}>esta semana</span>
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setWeekOffset((w) => w - 1)}
            className="w-8 h-8 rounded-lg flex items-center justify-center"
            style={{ background: "rgba(255,255,255,0.05)", color: "#8A8A8A" }}>‹</button>
          <span className="font-inter text-xs px-3" style={{ color: "#8A8A8A" }}>{label}</span>
          <button onClick={() => setWeekOffset((w) => w + 1)}
            className="w-8 h-8 rounded-lg flex items-center justify-center"
            style={{ background: "rgba(255,255,255,0.05)", color: "#8A8A8A" }}>›</button>
        </div>
      </div>

      {loading ? <Loader /> : (
        <div className="flex flex-col gap-6">
          {/* Métricas rápidas */}
          <div className="grid grid-cols-3 gap-3">
            <Metric label="Ventas" value={`$${ingresoTotal.toLocaleString("es-MX", { minimumFractionDigits: 0 })}`} sub={`${pedidosConIngreso.length} pedidos`} color="#4A5E3A" />
            <Metric label="Botellas" value={String(botellasTotales)} sub="vendidas" color="#B8860B" />
            <Metric label="Regalos" value={String(regalos)} sub="pedidos sin cargo" color="#7A2030" />
          </div>

          <Panel title="Dinero recibido esta semana">
            <p className="font-cormorant text-3xl" style={{ color: "#F5F0E8" }}>${suma(pagos).toLocaleString("es-MX")}</p>
            <div className="flex flex-wrap gap-x-5 gap-y-1 mt-2 font-inter text-xs" style={{ color: "#8A8A8A" }}>
              {["transferencia", "efectivo", "tarjeta"].map((metodo) => (
                <span key={metodo}>{metodo.charAt(0).toUpperCase() + metodo.slice(1)}: ${suma(pagos.filter((m) => m.metodo_pago === metodo)).toLocaleString("es-MX")}</span>
              ))}
            </div>
            <p className="font-inter text-xs mt-3" style={{ color: "#555" }}>
              Créditos regalados: ${regalado.toLocaleString("es-MX")} · Saldo total por entregar a miembros: ${saldoPorEntregar.toLocaleString("es-MX")}
            </p>
          </Panel>

          {/* Por fórmula */}
          {porFormula.length > 0 && (
            <Panel title="Por fórmula">
              <div className="flex flex-col gap-3">
                {porFormula.map((f) => (
                  <div key={f.id} className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-2 h-2 rounded-full" style={{ backgroundColor: f.color_acento }} />
                      <span className="font-inter text-sm" style={{ color: "#F5F0E8" }}>{f.nombre}</span>
                      <span className="font-inter text-xs" style={{ color: "#555" }}>{f.botellas} bot.</span>
                    </div>
                    <span className="font-cormorant text-lg" style={{ color: f.color_acento }}>
                      ${f.ingreso.toLocaleString("es-MX", { minimumFractionDigits: 0 })}
                    </span>
                  </div>
                ))}
              </div>
            </Panel>
          )}

          {/* Precios por fórmula */}
          <Panel title="Precios por botella">
            <div className="flex flex-col gap-3">
              {formulas.map((f) => (
                <div key={f.id} className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-2 h-2 rounded-full" style={{ backgroundColor: f.color_acento }} />
                    <span className="font-inter text-sm" style={{ color: "#F5F0E8" }}>{f.nombre}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-inter text-sm" style={{ color: "#555" }}>$</span>
                    <input
                      type="number"
                      defaultValue={f.precio}
                      min={0}
                      step={5}
                      onBlur={(e) => {
                        const val = parseFloat(e.target.value);
                        if (!isNaN(val) && val !== f.precio) updatePrecio(f.id, val);
                      }}
                      className="w-24 rounded-lg px-3 py-1.5 font-inter text-sm outline-none text-right"
                      style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F0E8" }}
                      onFocus={(e) => (e.currentTarget.style.borderColor = "#4A5E3A")}
                    />
                    <span className="font-inter text-xs w-4" style={{ color: "#4A5E3A" }}>
                      {savingPrecio === f.id ? "…" : savedPrecio === f.id ? "✓" : ""}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          {/* Pedidos de la semana con opciones financieras */}
          {pedidos.length > 0 && (
            <Panel title="Pedidos — ajustes financieros">
              <div className="flex flex-col gap-2">
                {pedidos.map((p) => (
                  <PedidoFinRow key={p.id} p={p} onToggleRegalo={toggleRegalo} onDescuento={updateDescuento} />
                ))}
              </div>
            </Panel>
          )}

          {pedidos.length === 0 && (
            <div className="rounded-2xl p-10 text-center" style={{ border: "1px dashed rgba(255,255,255,0.08)" }}>
              <p className="font-inter text-sm" style={{ color: "#555" }}>Sin pedidos esta semana.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PedidoFinRow({ p, onToggleRegalo, onDescuento }: {
  p: Pedido;
  onToggleRegalo: (id: string, actual: boolean) => void;
  onDescuento: (id: string, d: number) => void;
}) {
  const [desc, setDesc] = useState(p.descuento ?? 0);
  const total = precioFinal(p);

  return (
    <div className="flex items-center gap-3 rounded-xl px-4 py-3"
      style={{ background: p.es_regalo ? "rgba(122,32,48,0.06)" : "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.05)" }}>
      <div className="flex-1 min-w-0">
        <p className="font-inter text-sm truncate" style={{ color: "#F5F0E8" }}>
          {p.clientes?.nombre ?? "—"}
        </p>
        <p className="font-inter text-xs" style={{ color: p.formulas?.color_acento ?? "#8A8A8A" }}>
          {p.formulas?.nombre} ×{p.cantidad} · {new Date(p.dia_entrega + "T12:00:00").toLocaleDateString("es-MX", { weekday: "short", day: "numeric" })}
        </p>
      </div>

      {/* Descuento */}
      {!p.es_regalo && (
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            value={desc}
            min={0}
            max={100}
            step={5}
            onChange={(e) => setDesc(Number(e.target.value))}
            onBlur={() => onDescuento(p.id, desc)}
            className="w-14 rounded-lg px-2 py-1 font-inter text-xs outline-none text-center"
            style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.08)", color: "#F5F0E8" }}
          />
          <span className="font-inter text-xs" style={{ color: "#555" }}>%</span>
        </div>
      )}

      {/* Regalo toggle */}
      <button
        onClick={() => onToggleRegalo(p.id, p.es_regalo)}
        className="rounded-lg px-2.5 py-1 font-inter text-xs transition-all"
        style={{
          background: p.es_regalo ? "rgba(122,32,48,0.2)" : "rgba(255,255,255,0.05)",
          color: p.es_regalo ? "#7A2030" : "#555",
        }}>
        {p.es_regalo ? "♥ Regalo" : "Regalo"}
      </button>

      {/* Total */}
      <span className="font-cormorant text-lg w-16 text-right"
        style={{ color: p.es_regalo ? "#444" : "#F5F0E8" }}>
        {p.es_regalo ? "—" : `$${total.toLocaleString("es-MX", { minimumFractionDigits: 0 })}`}
      </span>
    </div>
  );
}

function Metric({ label, value, sub, color }: { label: string; value: string; sub: string; color: string }) {
  return (
    <div className="rounded-2xl p-5" style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.07)" }}>
      <p className="font-inter text-xs uppercase tracking-widest mb-2" style={{ color: "#8A8A8A" }}>{label}</p>
      <p className="font-cormorant font-light" style={{ fontSize: "2rem", color: "#F5F0E8", lineHeight: 1 }}>{value}</p>
      <p className="font-inter text-xs mt-2" style={{ color }}>{sub}</p>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl p-6" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)" }}>
      <h2 className="font-inter text-xs uppercase tracking-widest mb-4" style={{ color: "#8A8A8A" }}>{title}</h2>
      {children}
    </div>
  );
}

function Loader() {
  return (
    <div className="flex justify-center py-16">
      <div className="w-5 h-5 rounded-full border-2 animate-spin" style={{ borderColor: "#4A5E3A", borderTopColor: "transparent" }} />
    </div>
  );
}
