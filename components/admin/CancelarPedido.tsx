"use client";

import { useEffect, useState } from "react";
import Hoja, { botonSec, campo } from "@/components/admin/Hoja";
import { adminDb } from "@/lib/admin-db";
import { adminWrite } from "@/lib/admin-api";
import { textoCancelacion } from "@/lib/cancelacion";
import { formatDateLabel } from "@/lib/dates";
import { nombreLinea } from "@/lib/catalogo";
import { buildWhatsAppUrl } from "@/lib/whatsapp";

type Linea = {
  id: string; estado: string; cantidad: number; dia_entrega: string; presentacion_nombre: string | null;
  formulas: { nombre: string } | null;
  clientes: { nombre: string; telefono: string | null } | null;
};

export type AccionPedido = { ids: string[]; accion: "cancelar" | "eliminar" };

/** Cancelar o eliminar: decide qué pasa con el saldo y qué verá el miembro. */
export default function CancelarPedido({ ids, accion, onClose, onDone }: AccionPedido & { onClose: () => void; onDone: () => void }) {
  const [lineas, setLineas] = useState<Linea[] | null>(null);
  const [retenido, setRetenido] = useState(0);
  const [devolver, setDevolver] = useState<boolean | null>(null);
  const [avisar, setAvisar] = useState(accion === "cancelar");
  const [mensaje, setMensaje] = useState("");
  const [saving, setSaving] = useState(false);
  const [listo, setListo] = useState(false);

  useEffect(() => {
    Promise.all([
      adminDb.from("pedidos").select("id, estado, cantidad, dia_entrega, presentacion_nombre, formulas(nombre), clientes(nombre, telefono)").in("id", ids),
      adminDb.from("movimientos_balance").select("monto").in("referencia_pedido", ids),
    ]).then(([p, m]) => {
      setLineas((p.data ?? []) as unknown as Linea[]);
      setRetenido(Math.max(0, -(m.data ?? []).reduce((s, x) => s + Number(x.monto), 0)));
    });
  }, [ids]);

  if (!lineas) return <Hoja titulo="Un momento…" onClose={onClose}><p /></Hoja>;

  const yaCancelado = lineas.every((l) => l.estado === "cancelado");
  const preparado = lineas.some((l) => l.estado === "preparado" || l.estado === "entregado");
  const preguntar = preparado && retenido > 0;
  const cliente = lineas[0]?.clientes;
  const resumen = preguntar && devolver !== true
    ? { devuelto: 0, retenido }
    : { devuelto: retenido, retenido: 0 };
  const dia = lineas[0] ? formatDateLabel(lineas[0].dia_entrega) : "";
  const aviso = `Cancelamos tu pedido del ${dia}. ${textoCancelacion(resumen)}${mensaje.trim() ? ` ${mensaje.trim()}` : ""}`;

  async function confirmar() {
    setSaving(true);
    const estado = accion === "cancelar" ? "cancelado" : "eliminado";
    for (const id of ids) {
      const payload = yaCancelado ? { estado } : {
        estado,
        devolver_saldo: preguntar ? devolver : null,
        cancelado_por: "admin",
        cancelado_mensaje: mensaje.trim() || null,
        aviso_cancelacion: avisar,
      };
      const res = await adminWrite("pedidos", "update", payload, [{ column: "id", value: id }]);
      if (!res.ok) { setSaving(false); return; }
    }
    onDone();
    if (avisar && !yaCancelado && cliente?.telefono) setListo(true);
    else onClose();
  }

  const titulo = accion === "cancelar" ? "Cancelar pedido" : "Eliminar pedido";

  if (listo && cliente?.telefono) {
    return (
      <Hoja titulo="Listo" onClose={onClose}>
        <p className="font-inter text-sm mb-4" style={{ color: "#C0B8AE" }}>{cliente.nombre} verá el aviso al abrir Mi LUMO.</p>
        <a href={buildWhatsAppUrl(cliente.telefono, `Hola ${cliente.nombre}. ${aviso}`)} target="_blank" rel="noopener noreferrer"
          className="block text-center rounded-full py-3 font-inter text-sm font-semibold mb-2"
          style={{ background: "rgba(37,211,102,0.12)", color: "#25D366", border: "1px solid rgba(37,211,102,0.3)" }}>
          Avisarle por WhatsApp
        </a>
        <button type="button" onClick={onClose} className="w-full rounded-full py-2.5 font-inter text-sm" style={botonSec}>Cerrar</button>
      </Hoja>
    );
  }

  return (
    <Hoja titulo={titulo} onClose={onClose}>
      <p className="font-inter text-sm mb-1" style={{ color: "#F5F0E8" }}>{cliente?.nombre} · {dia}</p>
      {lineas.map((l) => (
        <p key={l.id} className="font-inter text-xs" style={{ color: "#8A8A8A" }}>{l.cantidad}x {nombreLinea(l.formulas?.nombre, l.presentacion_nombre)}</p>
      ))}

      {!yaCancelado && preguntar && (
        <fieldset className="mt-4">
          <legend className="font-inter text-xs mb-2" style={{ color: "#B8860B" }}>Ya estaba preparado. ¿Qué hacemos con sus ${retenido}?</legend>
          <div className="grid grid-cols-2 gap-2">
            {[{ v: true, t: `Devolver $${retenido}` }, { v: false, t: "No devolver" }].map((o) => (
              <button key={o.t} type="button" onClick={() => setDevolver(o.v)} aria-pressed={devolver === o.v}
                className="rounded-xl py-2.5 font-inter text-xs"
                style={devolver === o.v ? { background: "rgba(184,134,11,0.2)", color: "#E6A800", border: "1px solid rgba(184,134,11,0.4)" } : botonSec}>
                {o.t}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {!yaCancelado && !preguntar && retenido > 0 && (
        <p className="font-inter text-xs mt-4" style={{ color: "#6DBF67" }}>Se devolverán ${retenido} a su saldo.</p>
      )}

      {!yaCancelado && (
        <>
          <label className="flex items-center gap-2 mt-4 font-inter text-xs" style={{ color: "#C0B8AE" }}>
            <input type="checkbox" checked={avisar} onChange={(e) => setAvisar(e.target.checked)} />
            Avisar al miembro
          </label>
          {avisar && (
            <>
              <textarea value={mensaje} onChange={(e) => setMensaje(e.target.value)} maxLength={200} rows={2}
                placeholder="Mensaje personal (opcional)" aria-label="Mensaje para el miembro" className="mt-3" style={campo} />
              {(!preguntar || devolver !== null) && (
                <div className="rounded-xl px-4 py-3 mt-2" style={{ background: "#F4EFE7" }}>
                  <p className="font-inter text-[0.65rem] uppercase tracking-widest mb-1" style={{ color: "#9A9490" }}>Así lo verá</p>
                  <p className="font-inter text-xs" style={{ color: "#3A3A3A" }}>{aviso}</p>
                </div>
              )}
            </>
          )}
        </>
      )}

      <button type="button" onClick={confirmar} disabled={saving || (!yaCancelado && preguntar && devolver === null)}
        className="w-full rounded-full py-3 font-inter text-sm font-semibold mt-5 disabled:opacity-40"
        style={{ background: "rgba(122,32,48,0.35)", color: "#FF8FA3", border: "1px solid rgba(122,32,48,0.6)" }}>
        {saving ? "Guardando…" : titulo}
      </button>
    </Hoja>
  );
}
