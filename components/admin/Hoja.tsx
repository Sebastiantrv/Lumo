"use client";

export const botonSec: React.CSSProperties = {
  background: "rgba(255,255,255,0.05)", color: "#8A8A8A", border: "1px solid rgba(255,255,255,0.08)",
};

export const campo: React.CSSProperties = {
  background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F0E8",
  borderRadius: 12, padding: "10px 14px", fontSize: "0.875rem", width: "100%", outline: "none",
};

/** Ventana del admin. */
export default function Hoja({ titulo, onClose, children }: { titulo: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(8px)" }} onClick={onClose}>
      <div role="dialog" aria-label={titulo} onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl p-6 max-h-[90vh] overflow-y-auto"
        style={{ background: "#171717", border: "1px solid rgba(255,255,255,0.08)" }}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-cormorant text-xl font-light" style={{ color: "#F5F0E8" }}>{titulo}</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="w-8 h-8 rounded-full" style={botonSec}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}
