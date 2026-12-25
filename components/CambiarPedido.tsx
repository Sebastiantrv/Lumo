"use client";

import { useState } from "react";
import type { LumoConfig } from "@/lib/config";
import { addDays, capitalize, entregaAbierta, formatDateLabel, todayStr } from "@/lib/dates";

/** El miembro mueve o cancela su pedido sin pedir permiso, antes de la hora límite. */
export default function CambiarPedido({ token, diaActual, config, onClose, onDone }: {
  token: string;
  diaActual: string;
  config: LumoConfig;
  onClose: () => void;
  onDone: () => void;
}) {
  const [paso, setPaso] = useState<"elegir" | "mover" | "cancelar" | "listo">("elegir");
  const [dia, setDia] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [hecho, setHecho] = useState("");

  const dias = Array.from({ length: 14 }, (_, i) => addDays(todayStr(), i + 1))
    .filter((d) => d !== diaActual && entregaAbierta(d, config.diasEntrega, config.horaLimiteCambios));

  async function enviar(accion: "mover" | "cancelar") {
    setEnviando(true);
    setError("");
    try {
      const res = await fetch("/api/pedido/cambiar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, accion, dia: accion === "mover" ? dia : undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "No pudimos hacer el cambio. Intenta de nuevo.");
      } else {
        setHecho(accion === "mover" ? `Tu entrega ahora es el ${formatDateLabel(dia)}.` : "Cancelamos tu pedido y tu saldo ya regresó.");
        setPaso("listo");
        onDone();
      }
    } catch {
      setError("No pudimos conectar. Revisa tu internet e intenta de nuevo.");
    }
    setEnviando(false);
  }

  const principal = "w-full rounded-full py-3.5 font-inter text-sm font-semibold disabled:opacity-40";
  const opcion = "w-full rounded-2xl px-5 py-4 text-left";
  const volver = (
    <button type="button" onClick={() => { setError(""); setPaso("elegir"); }} className="w-full mt-3 py-2 font-inter text-xs" style={{ color: "#9A9490" }}>
      Volver
    </button>
  );

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-5" style={{ background: "rgba(0,0,0,0.4)", backdropFilter: "blur(6px)" }} onClick={onClose}>
      <div role="dialog" aria-label="Cambiar pedido" onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl p-7 max-h-[90vh] overflow-y-auto"
        style={{ background: "#F4EFE7", boxShadow: "0 20px 60px rgba(0,0,0,0.15)" }}>
        {paso === "elegir" && (
          <>
            <h2 className="font-cormorant text-2xl font-light mb-5" style={{ color: "#1A1A1A" }}>Cambiar pedido</h2>
            <button type="button" onClick={() => setPaso("mover")} className={`${opcion} mb-3`} style={{ background: "rgba(74,94,58,0.06)", border: "1px solid rgba(74,94,58,0.15)" }}>
              <span className="font-inter text-[15px] font-semibold block" style={{ color: "#1A1A1A" }}>Cambiar fecha de entrega</span>
              <span className="font-inter text-[13px] block mt-1" style={{ color: "#8A8580" }}>Se mueve al instante, si hay lugar</span>
            </button>
            <button type="button" onClick={() => setPaso("cancelar")} className={opcion} style={{ background: "rgba(122,32,48,0.05)", border: "1px solid rgba(122,32,48,0.12)" }}>
              <span className="font-inter text-[15px] font-semibold block" style={{ color: "#7A2030" }}>Cancelar pedido</span>
              <span className="font-inter text-[13px] block mt-1" style={{ color: "#8A8580" }}>Tu saldo regresa al instante</span>
            </button>
            <button type="button" onClick={onClose} className="w-full mt-3 py-2 font-inter text-xs" style={{ color: "#9A9490" }}>Cerrar</button>
          </>
        )}

        {paso === "mover" && (
          <>
            <h2 className="font-cormorant text-2xl font-light mb-4" style={{ color: "#1A1A1A" }}>Nueva fecha</h2>
            <div className="flex flex-col gap-2 mb-4">
              {dias.map((d) => (
                <button key={d} type="button" onClick={() => setDia(d)} aria-pressed={dia === d} className="rounded-xl px-4 py-3 text-left font-inter text-sm"
                  style={{ background: "#fff", color: "#1A1A1A", border: `1px solid ${dia === d ? "#4A5E3A" : "rgba(0,0,0,0.06)"}` }}>
                  {capitalize(formatDateLabel(d))}
                </button>
              ))}
              {dias.length === 0 && <p className="font-inter text-xs" style={{ color: "#8A8580" }}>No hay otras fechas abiertas por ahora.</p>}
            </div>
            <button type="button" onClick={() => enviar("mover")} disabled={!dia || enviando} className={principal} style={{ background: "#4A5E3A", color: "#F4EFE7" }}>
              {enviando ? "Moviendo…" : "Confirmar cambio"}
            </button>
            {error && <p role="alert" className="font-inter text-xs text-center mt-3" style={{ color: "#7A2030" }}>{error}</p>}
            {volver}
          </>
        )}

        {paso === "cancelar" && (
          <>
            <h2 className="font-cormorant text-2xl font-light mb-2" style={{ color: "#1A1A1A" }}>¿Cancelar tu pedido?</h2>
            <p className="font-inter text-[13px] mb-5" style={{ color: "#8A8580" }}>
              Lo que pagaste regresa a tu Balance LUMO al instante. Tu lugar ese día queda libre.
            </p>
            <button type="button" onClick={() => enviar("cancelar")} disabled={enviando} className={principal} style={{ background: "#7A2030", color: "#F4EFE7" }}>
              {enviando ? "Cancelando…" : "Sí, cancelar pedido"}
            </button>
            {error && <p role="alert" className="font-inter text-xs text-center mt-3" style={{ color: "#7A2030" }}>{error}</p>}
            {volver}
          </>
        )}

        {paso === "listo" && (
          <>
            <h2 className="font-cormorant text-2xl font-light mb-2 text-center" style={{ color: "#1A1A1A" }}>Listo</h2>
            <p className="font-inter text-sm text-center mb-6" style={{ color: "#6A6A6A" }}>{hecho}</p>
            <button type="button" onClick={onClose} className={principal} style={{ background: "#1A1A1A", color: "#F4EFE7" }}>Cerrar</button>
          </>
        )}
      </div>
    </div>
  );
}
