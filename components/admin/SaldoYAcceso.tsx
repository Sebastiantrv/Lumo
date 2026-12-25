"use client";

import { useEffect, useState } from "react";
import Hoja, { botonSec, campo } from "@/components/admin/Hoja";
import { adminWrite } from "@/lib/admin-api";
import { fetchConfig } from "@/lib/config";
import { buildWhatsAppUrl } from "@/lib/whatsapp";

type Mov = { id: string; tipo: string; monto: number; origen?: string | null; anula_id?: string | null };

/** Lo máximo que se puede devolver en dinero: nunca saldo regalado. */
export function maximoReembolsable(movimientos: Mov[]): number {
  const anuladas = new Set(movimientos.map((m) => m.anula_id).filter(Boolean));
  const saldo = movimientos.reduce((s, m) => s + Number(m.monto), 0);
  const pagado = movimientos.filter((m) => m.tipo === "recarga" && m.origen === "pago" && !anuladas.has(m.id)).reduce((s, m) => s + Number(m.monto), 0);
  const devuelto = -movimientos.filter((m) => m.origen === "reembolso").reduce((s, m) => s + Number(m.monto), 0);
  return Math.max(0, Math.min(saldo, pagado - devuelto));
}

/** Anular una recarga mal capturada. No se borra: se registra el movimiento contrario. */
export function AnularRecarga({ clienteId, movimiento, movimientos, onDone }: {
  clienteId: string; movimiento: Mov; movimientos: Mov[]; onDone: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [saving, setSaving] = useState(false);
  if (movimiento.tipo !== "recarga" || movimientos.some((m) => m.anula_id === movimiento.id)) return null;

  async function anular(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await adminWrite("movimientos_balance", "insert", {
      cliente_id: clienteId, tipo: "ajuste", monto: 0, origen: "anulacion", anula_id: movimiento.id,
      descripcion: `Corrección: ${motivo.trim()}`,
    });
    setSaving(false);
    if (res.ok) { setAbierto(false); onDone(); }
  }

  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} className="font-inter text-[0.65rem] underline" style={{ color: "#777" }}>Anular</button>
      {abierto && (
        <Hoja titulo="Anular recarga" onClose={() => setAbierto(false)}>
          <form onSubmit={anular} className="flex flex-col gap-3">
            <p className="font-inter text-xs" style={{ color: "#8A8A8A" }}>Se restarán ${movimiento.monto} de su saldo. La recarga queda en el historial junto a la corrección.</p>
            <input required minLength={3} maxLength={120} value={motivo} onChange={(e) => setMotivo(e.target.value)}
              placeholder="Motivo (el miembro lo verá)" aria-label="Motivo" style={campo} />
            <button type="submit" disabled={saving || motivo.trim().length < 3} className="rounded-full py-3 font-inter text-sm font-semibold disabled:opacity-40"
              style={{ background: "rgba(122,32,48,0.35)", color: "#FF8FA3", border: "1px solid rgba(122,32,48,0.6)" }}>
              {saving ? "Guardando…" : "Anular recarga"}
            </button>
          </form>
        </Hoja>
      )}
    </>
  );
}

/** Devolver dinero de verdad: resta saldo y queda registrado con su método. */
export function Reembolso({ clienteId, movimientos, onDone }: { clienteId: string; movimientos: Mov[]; onDone: () => void }) {
  const [abierto, setAbierto] = useState(false);
  const [monto, setMonto] = useState("");
  const [metodo, setMetodo] = useState("");
  const [motivo, setMotivo] = useState("");
  const [saving, setSaving] = useState(false);
  const maximo = maximoReembolsable(movimientos);
  const valor = Number(monto);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await adminWrite("movimientos_balance", "insert", {
      cliente_id: clienteId, tipo: "ajuste", monto: -valor, origen: "reembolso", metodo_pago: metodo,
      descripcion: `Reembolso: ${motivo.trim()}`,
    });
    setSaving(false);
    if (res.ok) { setAbierto(false); setMonto(""); setMotivo(""); setMetodo(""); onDone(); }
  }

  if (maximo <= 0) return null;
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} className="font-inter text-xs px-2.5 py-1 rounded-lg" style={botonSec}>Reembolso</button>
      {abierto && (
        <Hoja titulo="Reembolsar dinero" onClose={() => setAbierto(false)}>
          <form onSubmit={guardar} className="flex flex-col gap-3">
            <p className="font-inter text-xs" style={{ color: "#8A8A8A" }}>Máximo ${maximo}: solo lo que pagó y no ha usado. Primero devuelve el dinero y luego regístralo aquí.</p>
            <input type="number" min={1} max={maximo} step="0.01" required value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="Monto" aria-label="Monto" style={campo} />
            <div className="grid grid-cols-3 gap-2">
              {["transferencia", "efectivo", "tarjeta"].map((m) => (
                <button key={m} type="button" onClick={() => setMetodo(m)} aria-pressed={metodo === m} className="rounded-xl py-2 font-inter text-xs capitalize"
                  style={metodo === m ? { background: "rgba(184,134,11,0.2)", color: "#E6A800", border: "1px solid rgba(184,134,11,0.4)" } : botonSec}>
                  {m}
                </button>
              ))}
            </div>
            <input required minLength={3} maxLength={120} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (el miembro lo verá)" aria-label="Motivo" style={campo} />
            <button type="submit" disabled={saving || !metodo || !(valor > 0 && valor <= maximo) || motivo.trim().length < 3}
              className="rounded-full py-3 font-inter text-sm font-semibold disabled:opacity-40" style={{ background: "#F5F0E8", color: "#111" }}>
              {saving ? "Guardando…" : "Registrar reembolso"}
            </button>
          </form>
        </Hoja>
      )}
    </>
  );
}

/** Clave de activación, sesiones y bloqueo de un miembro. */
export function AccesoMiembro({ cliente, onDone }: {
  cliente: { id: string; nombre: string; telefono: string | null; bloqueado_hasta?: string | null };
  onDone: () => void;
}) {
  const [clave, setClave] = useState("");
  const [aviso, setAviso] = useState("");
  const [activo, setActivo] = useState<boolean | null>(null);
  const bloqueado = !!cliente.bloqueado_hasta && new Date(cliente.bloqueado_hasta) > new Date();

  useEffect(() => { fetchConfig().then((c) => setActivo(c.segundoPaso)); }, []);

  async function pedir(accion: "clave" | "cerrar" | "desbloquear") {
    if (accion === "cerrar" && !confirm(`¿Cerrar la sesión de ${cliente.nombre} en todos sus dispositivos?`)) return;
    const res = await fetch("/api/admin/acceso", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cliente_id: cliente.id, accion }),
    });
    const data = await res.json().catch(() => ({}));
    if (!data.ok) return alert(data.error ?? "No se pudo completar");
    setClave(data.clave ?? "");
    setAviso(accion === "cerrar" ? "Sesiones cerradas." : accion === "desbloquear" ? "Desbloqueado." : "");
    onDone();
  }

  return (
    <div className="px-6 py-4" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
      <p className="font-inter text-xs uppercase tracking-widest mb-2" style={{ color: "#555" }}>Acceso</p>
      {bloqueado && <p className="font-inter text-xs mb-2" style={{ color: "#E05070" }}>Bloqueado por intentos fallidos.</p>}
      <div className="flex flex-wrap gap-2">
        {activo && <button type="button" onClick={() => pedir("clave")} className="rounded-lg px-3 py-2 font-inter text-xs" style={botonSec}>Generar clave</button>}
        <button type="button" onClick={() => pedir("cerrar")} className="rounded-lg px-3 py-2 font-inter text-xs" style={botonSec}>Cerrar sus sesiones</button>
        {bloqueado && <button type="button" onClick={() => pedir("desbloquear")} className="rounded-lg px-3 py-2 font-inter text-xs" style={botonSec}>Desbloquear</button>}
      </div>
      {activo === false && <p className="font-inter text-[0.65rem] mt-2" style={{ color: "#555" }}>El segundo paso está apagado (Configuración).</p>}
      {aviso && <p className="font-inter text-xs mt-2" style={{ color: "#6DBF67" }}>{aviso}</p>}
      {clave && (
        <div className="rounded-xl p-3 mt-3" style={{ background: "rgba(184,134,11,0.08)", border: "1px solid rgba(184,134,11,0.25)" }}>
          <p className="font-inter text-xs" style={{ color: "#8A8A8A" }}>Sirve una vez, durante 24 horas. No se vuelve a mostrar.</p>
          <p className="font-cormorant text-3xl tracking-[0.3em] my-1" data-testid="clave" style={{ color: "#E6A800" }}>{clave}</p>
          {cliente.telefono && (
            <a href={buildWhatsAppUrl(cliente.telefono, `Hola ${cliente.nombre}. Tu clave para entrar a Mi LUMO es ${clave}. Sirve una vez, durante 24 horas.`)}
              target="_blank" rel="noopener noreferrer" className="font-inter text-xs" style={{ color: "#25D366" }}>
              Enviar por WhatsApp →
            </a>
          )}
        </div>
      )}
    </div>
  );
}
