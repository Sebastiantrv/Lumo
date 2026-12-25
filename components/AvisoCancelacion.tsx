"use client";

import { useEffect, useRef } from "react";

/** Aviso sobrio de un pedido que LUMO canceló: qué pasó y qué pasó con el saldo. */
export default function AvisoCancelacion({ dia, detalle, dinero, mensaje, whatsapp, onClose }: {
  dia: string;
  detalle: string[];
  dinero: string;
  mensaje: string | null;
  whatsapp: string;
  onClose: () => void;
}) {
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    boton.current?.focus({ preventScroll: true });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", tecla);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", tecla);
    };
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Pedido cancelado"
      className="fixed inset-0 z-[70] flex items-center justify-center p-6"
      style={{ background: "rgba(30,34,24,0.45)", backdropFilter: "blur(10px)", animation: "lumoFadeIn 0.4s ease both" }}>
      <div className="w-full max-w-xs rounded-[28px] p-7 text-center"
        style={{ background: "#F9F6F0", boxShadow: "0 24px 60px rgba(30,34,24,0.25)", animation: "lumoFadeUp 0.6s cubic-bezier(0.22,1,0.36,1) both" }}>
        <p className="font-inter uppercase" style={{ fontSize: 10, letterSpacing: "0.3em", color: "#9A9A8A" }}>L U M O</p>
        <h2 className="font-cormorant font-light text-2xl mt-4" style={{ color: "#1A1A1A" }}>Cancelamos tu pedido</h2>
        <p className="font-inter text-xs mt-1 first-letter:uppercase" style={{ color: "#8A8A7A" }}>{dia}</p>
        <div className="mt-4">
          {detalle.map((l) => <p key={l} className="font-inter text-sm" style={{ color: "#3A3A3A" }}>{l}</p>)}
        </div>
        <p className="font-inter text-sm mt-4 rounded-2xl px-4 py-3" style={{ background: "rgba(74,94,58,0.08)", color: "#4A5E3A" }}>{dinero}</p>
        {mensaje && <p className="font-cormorant italic text-lg mt-4" style={{ color: "#5A5A4E" }}>&ldquo;{mensaje}&rdquo;</p>}
        <button ref={boton} onClick={onClose} className="font-inter text-sm mt-6 w-full py-3.5 rounded-full spring-press"
          style={{ background: "#4A5E3A", color: "#F4EFE7" }}>
          Entendido
        </button>
        <a href={`https://wa.me/${whatsapp}?text=${encodeURIComponent("Hola LUMO, tengo una duda sobre mi pedido cancelado.")}`}
          target="_blank" rel="noopener noreferrer" className="block font-inter text-xs mt-3" style={{ color: "#8A8A7A" }}>
          Tengo una duda
        </a>
      </div>
    </div>
  );
}
