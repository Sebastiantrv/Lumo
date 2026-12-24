"use client";

import { useEffect, useRef } from "react";
import GiftCard from "./GiftCard";

export default function GiftPopup({ monto, mensaje, onClose }: {
  monto: number;
  mensaje: string | null;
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
    <div role="dialog" aria-modal="true" aria-label="Recibiste un regalo"
      className="lumo-gift fixed inset-0 z-[70] flex items-center justify-center p-6"
      style={{ background: "rgba(30,34,24,0.45)", backdropFilter: "blur(10px)", animation: "lumoFadeIn 0.4s ease both" }}>
      <div className="w-full max-w-xs" style={{ animation: "giftCardIn 0.7s cubic-bezier(0.22, 1, 0.36, 1) both" }}>
        <GiftCard monto={monto} mensaje={mensaje} animar>
          <button ref={boton} onClick={onClose}
            className="font-inter text-sm mt-6 w-full py-3.5 rounded-full spring-press"
            style={{ background: "#4A5E3A", color: "#F4EFE7" }}>
            Gracias
          </button>
        </GiftCard>
      </div>
    </div>
  );
}
