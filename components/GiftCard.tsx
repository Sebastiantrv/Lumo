"use client";

import { useEffect, useState } from "react";

export const MENSAJE_REGALO_MAX = 140;
const MENSAJE_POR_DEFECTO = "Para tu próximo lote. Que lo disfrutes.";

/** Cuenta de 0 al monto; sin movimiento si el sistema lo pide. */
function useCuenta(monto: number, animar: boolean) {
  const [valor, setValor] = useState(animar ? 0 : monto);
  useEffect(() => {
    if (!animar || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setValor(monto);
      return;
    }
    let frame = 0;
    const inicio = performance.now() + 250;
    const paso = (t: number) => {
      const p = Math.min(Math.max((t - inicio) / 900, 0), 1);
      setValor(Math.round(monto * (1 - Math.pow(1 - p, 3))));
      if (p < 1) frame = requestAnimationFrame(paso);
      else setValor(monto);
    };
    frame = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(frame);
  }, [monto, animar]);
  return valor;
}

/** La tarjeta de regalo. La usan el aviso de Mi LUMO y la vista previa del admin. */
export default function GiftCard({ monto, mensaje, animar = false, children }: {
  monto: number;
  mensaje?: string | null;
  animar?: boolean;
  children?: React.ReactNode;
}) {
  const valor = useCuenta(monto, animar);
  const entra = (delay: number) => (animar ? { animation: `lumoFadeUp 0.6s ease ${delay}s both` } : undefined);

  return (
    <div className="relative overflow-hidden rounded-[28px] px-7 pt-9 pb-7 text-center"
      style={{ background: "linear-gradient(165deg, #FFFDF9 0%, #F4EFE7 100%)", boxShadow: "0 24px 60px rgba(40,48,30,0.22)" }}>
      {animar && <span aria-hidden className="gift-shine" />}

      <div aria-hidden className="relative mx-auto mb-5 w-16 h-16 flex items-center justify-center">
        {animar && <span className="gift-ring" />}
        {animar && <span className="gift-ring" style={{ animationDelay: "0.9s" }} />}
        <span className="relative w-16 h-16 rounded-full flex items-center justify-center" style={{ background: "rgba(74,94,58,0.1)" }}>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#4A5E3A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3s6 6.4 6 10.5a6 6 0 1 1-12 0C6 9.4 12 3 12 3z" />
          </svg>
        </span>
      </div>

      <p className="font-inter text-[0.65rem] font-medium tracking-[0.2em] uppercase" style={{ color: "#8A8A7A", ...entra(0.1) }}>
        Un regalo para ti
      </p>
      <p className="font-cormorant font-light mt-2" style={{ fontSize: "3.6rem", lineHeight: 1, color: "#B8860B", ...entra(0.2) }}>
        ${valor.toLocaleString("es-MX")}
      </p>
      <p className="font-inter text-xs mt-2" style={{ color: "#8A8A7A", ...entra(0.3) }}>en Balance LUMO</p>
      <div className="mx-auto my-5 h-px w-16" style={{ background: "rgba(74,94,58,0.2)" }} />
      <p className="font-cormorant italic text-lg leading-snug break-words" style={{ color: "#2D2D2D", ...entra(0.45) }}>
        {mensaje?.trim() || MENSAJE_POR_DEFECTO}
      </p>
      {children && <div style={entra(0.6)}>{children}</div>}
    </div>
  );
}
