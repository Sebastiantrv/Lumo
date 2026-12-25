"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { SESSION_KEY, memberFetch } from "@/lib/member-session";
import { CONFIG_DEFAULTS, fetchConfig } from "@/lib/config";
import { useConfig } from "@/lib/use-config";
import { todayStr } from "@/lib/dates";
import { buildWhatsAppUrl } from "@/lib/whatsapp";
import Navbar from "@/components/Navbar";
import GiftPopup from "@/components/GiftPopup";
import AvisoCancelacion from "@/components/AvisoCancelacion";
import { resumenCancelacion, textoCancelacion } from "@/lib/cancelacion";
import { entregaAbierta, formatDateLabel } from "@/lib/dates";
import { formatHoraLimite } from "@/lib/config";
import { nombreLinea, type Producto } from "@/lib/catalogo";

/* ── Types ── */
type Miembro = {
  id: string;
  nombre: string;
  codigo_miembro: string;
  telefono: string | null;
  email: string | null;
  empresa: string | null;
  restricciones: string | null;
  notas: string | null;
  activo: boolean;
  created_at: string;
};

type FormulaWithIngredients = Producto;

type Pedido = {
  id: string;
  cantidad: number;
  estado: string;
  dia_entrega: string;
  formula_id: string;
  presentacion_id: string | null;
  presentacion_nombre: string | null;
  cancelado_mensaje?: string | null;
  aviso_cancelacion?: boolean;
  token: string | null;
  numero_pedido: number | null;
  created_at: string;
  formulas: { nombre: string; color_acento: string } | null;
};

type Movimiento = {
  id: string;
  tipo: string;
  monto: number;
  descripcion: string;
  referencia_pedido: string | null;
  created_at: string;
  origen: string | null;
  mensaje: string | null;
  aviso_pendiente: boolean;
};

/* ── Constants ── */
const CREAM = "#F4EFE7";
const VERDE = "#4A5E3A";
const TROPICAL = "#B8860B";
const ACCENT = "#E6A800";
const ROJO = "#7A2030";

/* ── Main page ── */
export default function MiLumoPage() {
  const [miembro, setMiembro] = useState<Miembro | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    document.documentElement.style.backgroundColor = CREAM;
    document.body.style.backgroundColor = CREAM;
    return () => {
      document.documentElement.style.backgroundColor = "";
      document.body.style.backgroundColor = "";
    };
  }, []);

  // localStorage only ever holds the opaque signed token now — no name,
  // balance, phone, or cliente_id sits in the browser in the clear.
  // Every load re-verifies that token against the server and trusts
  // only what Supabase returns for it, so a hand-edited token (or one
  // pointing at someone else's session) simply fails verification
  // rather than granting access to their data.
  useEffect(() => {
    localStorage.removeItem("miembro_lumo"); // one-time cleanup of the old, unsigned session

    const stored = localStorage.getItem(SESSION_KEY);
    if (!stored) {
      setLoading(false);
      return;
    }

    (async () => {
      let token: string | undefined;
      try {
        token = JSON.parse(stored).token;
      } catch {
        localStorage.removeItem(SESSION_KEY);
        setLoading(false);
        return;
      }

      try {
        const res = await fetch("/api/mi-lumo/session", {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();

        if (res.ok) {
          setMiembro(data.miembro);
        } else {
          localStorage.removeItem(SESSION_KEY);
          setNotice(
            res.status === 403
              ? "Tu acceso a Mi LUMO no está activo en este momento."
              : "Tu sesión expiró. Ingresa nuevamente para continuar."
          );
        }
      } catch {
        localStorage.removeItem(SESSION_KEY);
        setNotice("No pudimos verificar tu sesión. Ingresa nuevamente.");
      }
      setLoading(false);
    })();
  }, []);

  function handleLogin(m: Miembro, token: string) {
    setMiembro(m);
    setNotice("");
    localStorage.setItem(SESSION_KEY, JSON.stringify({ token }));
  }

  function handleLogout() {
    setMiembro(null);
    localStorage.removeItem(SESSION_KEY);
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: CREAM }}>
        <div style={{ animation: "lumoFadeIn 0.8s ease both" }}>
          <span className="font-cormorant text-2xl tracking-[0.3em]" style={{ color: VERDE }}>
            L U M O
          </span>
        </div>
      </div>
    );
  }

  if (!miembro) return <LoginScreen onLogin={handleLogin} notice={notice} />;
  return <Dashboard miembro={miembro} onLogout={handleLogout} />;
}

/* ══════════════════════════════════════════════
   LOGIN
   ══════════════════════════════════════════════ */
function LoginScreen({ onLogin, notice }: { onLogin: (m: Miembro, token: string) => void; notice?: string }) {
  const searchParams = useSearchParams();
  const [codigo, setCodigo] = useState(() => searchParams.get("code") ?? "");
  const [telefono, setTelefono] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [pideClave, setPideClave] = useState(false);
  const [clave, setClave] = useState("");
  const { config } = useConfig();

  /** Huella de este navegador, por código de miembro. */
  const dispositivos = (): Record<string, string> => {
    try { return JSON.parse(localStorage.getItem("lumo_dispositivos") ?? "{}"); } catch { return {}; }
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const res = await fetch("/api/mi-lumo/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codigo, telefono, clave: clave || undefined, dispositivo: dispositivos()[codigo] }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "No pudimos verificar tus datos. Revisa tu código y WhatsApp.");
        setSubmitting(false);
        return;
      }
      if (data.requiere_clave) {
        setPideClave(true);
        setSubmitting(false);
        return;
      }
      localStorage.setItem("lumo_dispositivos", JSON.stringify({ ...dispositivos(), [codigo]: data.dispositivo }));
      onLogin(data.miembro, data.session_token);
    } catch {
      setError("No pudimos conectar. Intenta de nuevo en unos segundos.");
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ background: CREAM }}>
      <Navbar theme="light" sticky />

      <div className="flex-1 flex flex-col items-center justify-center px-6" style={{ animation: "lumoFadeUp 0.6s ease both" }}>
        <div className="w-full max-w-sm">
          <div className="text-center mb-10" style={{ animation: "lumoFadeUp 0.6s ease both", animationDelay: "0.1s" }}>
            <div className="w-16 h-16 rounded-full mx-auto mb-5 flex items-center justify-center" style={{ background: "rgba(74,94,58,0.08)" }}>
              <DropIcon size={24} color={VERDE} />
            </div>
            <h1 className="font-cormorant font-semibold text-2xl mb-2" style={{ color: "#2D2D2D" }}>
              Bienvenido a Mi LUMO
            </h1>
            <p className="font-inter text-sm" style={{ color: "#8A8A7A" }}>
              Tu espacio privado como miembro
            </p>
          </div>

          {notice && (
            <div
              className="rounded-xl px-4 py-3 mb-6 text-center"
              style={{ background: "rgba(74,94,58,0.05)", border: "1px solid rgba(74,94,58,0.1)", animation: "lumoFadeUp 0.5s ease both" }}
            >
              <p className="font-inter text-xs" style={{ color: "#6B6B5E" }}>{notice}</p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4" style={{ animation: "lumoFadeUp 0.6s ease both", animationDelay: "0.2s" }}>
            <div>
              <label className="font-inter text-xs mb-1.5 block" style={{ color: "#6B6B5E", letterSpacing: "0.06em" }}>
                Código LUMO
              </label>
              <div className="flex items-center rounded-xl overflow-hidden" style={{ background: "#fff", border: "1px solid rgba(74,94,58,0.15)" }}>
                <span className="px-3 font-inter text-base font-medium" style={{ color: VERDE }}>LM-</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={3}
                  value={codigo.replace(/^LM-/, "")}
                  onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 3))}
                  placeholder="000"
                  className="w-full py-3.5 pr-4 font-inter outline-none"
                  style={{ background: "transparent", color: "#2D2D2D", fontSize: "16px" }}
                />
              </div>
            </div>

            <div>
              <label className="font-inter text-xs mb-1.5 block" style={{ color: "#6B6B5E", letterSpacing: "0.06em" }}>
                WhatsApp registrado
              </label>
              <input
                type="tel"
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                placeholder="55 1234 5678"
                className="w-full rounded-xl py-3.5 px-4 font-inter outline-none"
                style={{ background: "#fff", border: "1px solid rgba(74,94,58,0.15)", color: "#2D2D2D", fontSize: "16px" }}
              />
            </div>

            {pideClave && (
              <div style={{ animation: "lumoFadeUp 0.4s ease both" }}>
                <label htmlFor="clave" className="font-inter text-xs mb-1.5 block" style={{ color: "#6B6B5E", letterSpacing: "0.06em" }}>
                  Clave de activación
                </label>
                <input id="clave" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={clave}
                  onChange={(e) => setClave(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="6 dígitos"
                  className="w-full rounded-xl py-3.5 px-4 font-inter outline-none tracking-[0.3em]"
                  style={{ background: "#fff", border: "1px solid rgba(74,94,58,0.15)", color: "#2D2D2D", fontSize: "16px" }} />
                <p className="font-inter text-xs mt-2" style={{ color: "#8A8A7A" }}>
                  Es la primera vez en este dispositivo.{" "}
                  <a href={`https://wa.me/${config.whatsappLumo}?text=${encodeURIComponent("Hola LUMO, necesito mi clave para entrar a Mi LUMO.")}`}
                    target="_blank" rel="noopener noreferrer" style={{ color: VERDE, textDecoration: "underline" }}>
                    Pídela por WhatsApp
                  </a>
                </p>
              </div>
            )}

            {error && (
              <p className="font-inter text-xs text-center py-2" style={{ color: ROJO, animation: "lumoShake 0.4s ease" }}>
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || codigo.length < 3 || !telefono.trim()}
              className="w-full rounded-xl py-3.5 font-inter text-sm font-medium transition-opacity disabled:opacity-40 spring-press"
              style={{ background: VERDE, color: CREAM }}
            >
              {submitting ? "Verificando…" : "Acceder a Mi LUMO"}
            </button>
          </form>

          <p className="text-center mt-8 font-inter text-xs" style={{ color: "#A0A090" }}>
            ¿Aún no eres miembro?{" "}
            <a href="/piloto" style={{ color: VERDE, textDecoration: "underline" }}>
              Únete al piloto
            </a>
          </p>
        </div>
      </div>

      <MiLumoFooter />
    </div>
  );
}

/* ══════════════════════════════════════════════
   DASHBOARD
   ══════════════════════════════════════════════ */
function Dashboard({ miembro, onLogout }: { miembro: Miembro; onLogout: () => void }) {
  const [formulas, setFormulas] = useState<FormulaWithIngredients[]>([]);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [movimientos, setMovimientos] = useState<Movimiento[]>([]);
  const [feedbackTokens, setFeedbackTokens] = useState<Set<string>>(new Set());
  const [balance, setBalance] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showReserva, setShowReserva] = useState(false);
  const [reservaPrefill, setReservaPrefill] = useState<ReservaLinea[] | null>(null);
  const [repetirAviso, setRepetirAviso] = useState("");
  const [showRecarga, setShowRecarga] = useState(false);
  const [tab, setTab] = useState<"historial" | "perfil">("historial");
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const touchStartY = useRef(0);
  const isPulling = useRef(false);
  const PULL_THRESHOLD = 80;

  function onTouchStart(e: React.TouchEvent) {
    if (window.scrollY === 0) {
      touchStartY.current = e.touches[0].clientY;
      isPulling.current = true;
    }
  }
  function onTouchMove(e: React.TouchEvent) {
    if (!isPulling.current) return;
    const dist = Math.max(0, e.touches[0].clientY - touchStartY.current);
    setPullDistance(Math.min(dist * 0.5, 120));
  }
  async function onTouchEnd() {
    if (!isPulling.current) return;
    isPulling.current = false;
    if (pullDistance >= PULL_THRESHOLD) {
      setRefreshing(true);
      await load();
      setRefreshing(false);
    }
    setPullDistance(0);
  }

  const load = useCallback(async () => {
    // El servidor filtra todo por el miembro del token; aquí no se consulta la base.
    let res: Response | null = null;
    try {
      res = await memberFetch("/api/mi-lumo/datos");
    } catch {
      res = null;
    }
    if (res?.status === 401 || res?.status === 403) {
      onLogout();
      return;
    }
    if (!res?.ok) {
      // Falla temporal: conservamos lo que ya había en pantalla.
      setLoadError(true);
      setLoading(false);
      return;
    }
    setLoadError(false);
    const { productos, pedidos: p, movimientos: m, feedbackTokens: fb } = await res.json();

    setFormulas(((productos ?? []) as Producto[]).map((x) => ({
      ...x,
      descripcion: x.descripcion ?? "Prensado en frío cada mañana.",
    })));
    setPedidos((p ?? []) as unknown as Pedido[]);
    setMovimientos((m ?? []) as unknown as Movimiento[]);
    setFeedbackTokens(new Set<string>(fb ?? []));
    setBalance((m ?? []).reduce((s: number, mov: { monto: number }) => s + mov.monto, 0));
    setLoading(false);
  }, [onLogout]);

  useEffect(() => { load(); }, [load]);

  // Al volver a la app se refresca, para que un regalo nuevo aparezca solo.
  useEffect(() => {
    const alVolver = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", alVolver);
    return () => document.removeEventListener("visibilitychange", alVolver);
  }, [load]);

  // `movimientos` viene del más nuevo al más viejo: se muestra primero el más viejo.
  const regalo = [...movimientos].reverse().find((m) => m.aviso_pendiente && m.monto > 0) ?? null;
  const regaloId = regalo?.id;
  const cerrarRegalo = useCallback(() => {
    if (!regaloId) return;
    setMovimientos((prev) => prev.map((m) => (m.id === regaloId ? { ...m, aviso_pendiente: false } : m)));
    // Si falla, la tarjeta vuelve a salir la próxima vez.
    memberFetch("/api/mi-lumo/regalo-visto", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: regaloId }),
    }).catch(() => {});
  }, [regaloId]);

  // Un aviso por pedido cancelado que aún no ha visto; van después de los regalos.
  const conAviso = pedidos.find((p) => p.aviso_cancelacion);
  const grupoAviso = conAviso ? pedidos.filter((p) => p.aviso_cancelacion && (p.token ?? p.id) === (conAviso.token ?? conAviso.id)) : [];
  const idsAviso = grupoAviso.map((p) => p.id).join(",");
  const cerrarAviso = useCallback(() => {
    const ids = idsAviso.split(",").filter(Boolean);
    if (!ids.length) return;
    setPedidos((prev) => prev.map((p) => (ids.includes(p.id) ? { ...p, aviso_cancelacion: false } : p)));
    memberFetch("/api/mi-lumo/aviso-visto", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    }).catch(() => {});
  }, [idsAviso]);
  const { config: ajustes } = useConfig();

  const hoy = todayStr();
  const hace3Dias = (() => { const d = new Date(); d.setDate(d.getDate() - 3); return d.toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" }); })();
  const pedidosVisibles = pedidos.filter((p) => p.estado !== "eliminado");
  const pedidosActivos = pedidosVisibles.filter(
    (p) => p.dia_entrega >= hoy && p.estado !== "cancelado" && p.estado !== "entregado"
  );
  const pedidosRecientes = pedidosVisibles.filter(
    (p) => p.estado === "entregado" && p.dia_entrega >= hace3Dias
  );
  const pedidosHistorial = pedidosVisibles.filter(
    (p) => (p.estado === "entregado" && p.dia_entrega < hace3Dias) || (p.estado === "cancelado") || (p.estado !== "entregado" && p.dia_entrega < hoy)
  );

  const memberSince = new Date(miembro.created_at).toLocaleDateString("es-MX", {
    month: "long",
    year: "numeric",
  });

  // El último pedido del miembro, sin importar su estado final: un pedido
  // cancelado también se puede repetir mientras sus fórmulas sigan activas.
  const ultimoGrupo = groupByToken(pedidosVisibles).sort((a, b) =>
    b.diaEntrega.localeCompare(a.diaEntrega)
  )[0] ?? null;

  /** Prellena ReservaFlow con las líneas de un pedido anterior y lleva al
   *  usuario al paso de fecha. No arrastra fecha ni estado del pedido: el
   *  flujo valida disponibilidad, capacidad y balance como siempre. */
  function repetirPedido(grupo: PedidoGroup) {
    const lineas: ReservaLinea[] = [];
    for (const l of grupo.lineas) {
      const producto = formulas.find((f) => f.id === l.formulaId && f.estado === "disponible");
      const pres = producto?.presentaciones.find((x) => x.id === l.presentacionId)
        ?? (l.presentacionId ? undefined : producto?.presentaciones[0]);
      if (!pres) {
        setRepetirAviso(
          "Este pedido ya no puede repetirse completo porque uno de sus productos no está disponible."
        );
        return;
      }
      const existente = lineas.find((x) => x.formulaId === l.formulaId && x.presentacionId === pres.id);
      if (existente) existente.cantidad += l.cantidad;
      else lineas.push({ formulaId: l.formulaId, presentacionId: pres.id, cantidad: l.cantidad });
    }
    if (lineas.length === 0) return;
    setRepetirAviso("");
    setReservaPrefill(lineas);
    setShowReserva(true);
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: CREAM }}>
        <div style={{ animation: "accentPulse 1.5s ease infinite" }}>
          <DropIcon size={28} color={VERDE} />
        </div>
      </div>
    );
  }

  // Sin datos no pintamos el dashboard: mostraría un balance de $0 que no es real.
  if (loadError && formulas.length === 0) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-6 text-center" style={{ background: CREAM }}>
        <p className="font-inter text-sm" style={{ color: "#6A6A6A" }}>No pudimos cargar tu información.</p>
        <button
          onClick={() => { setLoading(true); load(); }}
          className="rounded-full px-6 py-3 font-inter text-sm"
          style={{ background: VERDE, color: CREAM }}
        >
          Reintentar
        </button>
      </div>
    );
  }

  const groupedActivos = groupByToken(pedidosActivos).sort((a, b) => a.diaEntrega.localeCompare(b.diaEntrega));

  // Reservation flow takes over the screen
  if (showReserva) {
    return (
      <ReservaFlow
        key={reservaPrefill ? `repetir-${reservaPrefill.map((l) => `${l.presentacionId}x${l.cantidad}`).join("-")}` : "nueva"}
        miembro={miembro}
        formulas={formulas}
        balance={balance}
        prefill={reservaPrefill}
        onClose={() => { setShowReserva(false); setReservaPrefill(null); }}
        onSuccess={() => { setShowReserva(false); setReservaPrefill(null); load(); }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ background: CREAM }} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
      <Navbar theme="light" sticky onLogout={onLogout} />

      {/* Pull-to-refresh indicator */}
      {(pullDistance > 0 || refreshing) && (
        <div className="flex justify-center overflow-hidden" style={{ height: refreshing ? 48 : pullDistance, transition: refreshing ? "none" : "height 0.1s ease" }}>
          <div className="flex items-center justify-center py-2">
            <div
              className="w-5 h-5 rounded-full border-2"
              style={{
                borderColor: `${VERDE}30`,
                borderTopColor: VERDE,
                animation: refreshing ? "lumoSpin 0.6s linear infinite" : "none",
                transform: refreshing ? "none" : `rotate(${pullDistance * 3}deg)`,
                opacity: Math.min(pullDistance / PULL_THRESHOLD, 1),
              }}
            />
          </div>
        </div>
      )}

      <main className="flex-1 pb-8 max-w-3xl mx-auto w-full">
        {/* ── Membership header ── */}
        <section className="px-5 pt-7 pb-5 relative" style={{ animation: "lumoFadeUp 0.6s ease both" }}>
          <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(ellipse at 0% 0%, rgba(74,94,58,0.03) 0%, transparent 60%)" }} />
          <div className="flex items-center gap-4 relative">
            <div
              className="w-[52px] h-[52px] rounded-full flex-shrink-0 flex items-center justify-center"
              style={{
                background: "rgba(74,94,58,0.06)",
                border: "1px solid rgba(74,94,58,0.1)",
                animation: "lumoScaleIn 0.5s var(--spring) both",
                animationDelay: "0.15s",
              }}
            >
              <span className="font-cormorant font-light text-[1.35rem]" style={{ color: VERDE }}>
                {miembro.nombre.charAt(0).toUpperCase()}
              </span>
            </div>
            <div className="min-w-0" style={{ animation: "lumoFadeUp 0.5s ease both", animationDelay: "0.2s" }}>
              <p className="font-inter text-[0.7rem] mb-0.5" style={{ color: "#9A9A8A", letterSpacing: "0.04em" }}>
                {greeting()}
              </p>
              <h1
                className="font-cormorant font-light truncate"
                style={{ fontSize: "1.65rem", color: "#1A1A1A", lineHeight: 1.2, letterSpacing: "-0.01em" }}
              >
                {miembro.nombre.split(" ")[0]}
              </h1>
              <p className="font-inter text-[0.65rem] mt-1 flex items-center gap-1.5 flex-wrap" style={{ color: "#B5B5A5" }}>
                <span className="tracking-[0.08em] px-2 py-0.5 rounded-full" style={{ background: "rgba(74,94,58,0.05)", color: VERDE, border: "1px solid rgba(74,94,58,0.08)", fontSize: "0.6rem" }}>
                  {miembro.codigo_miembro}
                </span>
                <span style={{ color: "#D0D0C0" }}>·</span>
                <span>Miembro desde {memberSince}</span>
              </p>
            </div>
          </div>
        </section>

        <div className="mx-8 mb-5 h-px" style={{ background: `linear-gradient(90deg, transparent, ${VERDE}15, transparent)` }} />

        {/* ── Balance card ── */}
        <div
          className="mx-5 mb-5 rounded-2xl overflow-hidden"
          style={{ background: "#fff", boxShadow: "0 1px 12px rgba(0,0,0,0.04)", animation: "lumoFadeUp 0.5s ease both", animationDelay: "0.35s" }}
        >
          <div className="h-[2px]" style={{ background: `linear-gradient(90deg, ${VERDE}30, ${VERDE}60, ${VERDE}30)` }} />
          <div className="p-5">
            <div className="flex items-center gap-2 mb-4">
              <DropIcon size={14} color={VERDE} />
              <span className="font-inter text-[0.65rem] font-medium tracking-[0.14em] uppercase" style={{ color: "#8A8A7A" }}>
                Balance LUMO
              </span>
            </div>
            <div className="flex items-end justify-between mb-3">
              <span className="font-cormorant font-light" style={{ fontSize: "2.6rem", color: "#1A1A1A", lineHeight: 1 }}>
                ${balance.toLocaleString("es-MX")}
              </span>
              <button
                onClick={() => setShowRecarga(true)}
                className="font-inter text-xs px-4 py-3.5 rounded-full spring-press transition-all"
                style={{ background: "rgba(74,94,58,0.06)", color: VERDE, border: "1px solid rgba(74,94,58,0.1)" }}
              >
                Añadir balance
              </button>
            </div>
            <p className="font-inter text-[0.7rem]" style={{ color: "#A0A090" }}>
              {balance > 0
                ? "Disponible para tu próximo lote."
                : "Aún no tienes Balance LUMO."}
            </p>
          </div>
        </div>

        {/* ── Reservar mi LUMO — CTA principal ── */}
        <div className="mx-5 mb-7" style={{ animation: "lumoFadeUp 0.5s ease both", animationDelay: "0.4s" }}>
          <button
            onClick={() => balance > 0 ? setShowReserva(true) : setShowRecarga(true)}
            className="w-full rounded-2xl py-5 flex flex-col items-center gap-2 spring-press transition-all"
            style={{ background: VERDE, color: CREAM }}
          >
            <span className="flex items-center gap-2.5 font-inter text-sm font-medium tracking-wide">
              <BottleIcon size={18} color={CREAM} />
              Reservar mi LUMO
            </span>
            <span className="font-inter text-[0.7rem] opacity-60">
              Reserva tu próxima mañana
            </span>
          </button>
        </div>

          {/* ── Tu último LUMO — repetir pedido ── */}
        {ultimoGrupo && (
          <UltimoLumoCard grupo={ultimoGrupo} onRepetir={() => repetirPedido(ultimoGrupo)} />
        )}

        {/* ── Active orders ── */}
        {groupedActivos.length > 0 && (
          <section className="mx-5 mb-7" style={{ animation: "lumoFadeUp 0.5s ease both", animationDelay: "0.45s" }}>
            <h2 className="font-cormorant font-light text-lg mb-3" style={{ color: "#1A1A1A" }}>
              Próximas entregas
            </h2>
            <div className="flex flex-col gap-3">
              {groupedActivos.map((group) => (
                <PedidoGroupCard key={group.token} group={group} />
              ))}
            </div>
          </section>
        )}

        {/* ── Empty state ── */}
        {groupedActivos.length === 0 && (
          <div className="mx-5 mb-7 rounded-2xl p-7 text-center" style={{ background: "#fff", boxShadow: "0 1px 10px rgba(0,0,0,0.03)", animation: "lumoFadeUp 0.5s ease both", animationDelay: "0.45s" }}>
            <div className="w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: "rgba(74,94,58,0.05)" }}>
              <DropIcon size={18} color={`${VERDE}80`} />
            </div>
            <p className="font-cormorant font-light text-lg mb-1.5" style={{ color: "#1A1A1A" }}>
              {balance > 0 ? "Sin próximas entregas" : "Aún no tienes Balance LUMO"}
            </p>
            <p className="font-inter text-xs leading-relaxed" style={{ color: "#9A9A8A" }}>
              {balance > 0
                ? "Reserva tu próximo LUMO cuando quieras."
                : "Añade balance o reserva directamente tu próxima mañana."}
            </p>
          </div>
        )}

        {/* ── Recent deliveries ── */}
        {pedidosRecientes.length > 0 && (
          <section className="mx-5 mb-7" style={{ animation: "lumoFadeUp 0.5s ease both", animationDelay: "0.55s" }}>
            <h2 className="font-cormorant font-light text-lg mb-3" style={{ color: "#1A1A1A" }}>
              Entregas recientes
            </h2>
            <div className="flex flex-col gap-2.5">
              {pedidosRecientes.map((p) => (
                <Link
                  key={p.id}
                  href={p.token ? `/mi-pedido/${p.token}` : "#"}
                  className="rounded-2xl p-4 spring-press block"
                  style={{ background: "#fff", boxShadow: "0 1px 6px rgba(0,0,0,0.04)" }}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: p.formulas?.color_acento ?? VERDE }} />
                    <span className="font-inter text-sm flex-1" style={{ color: "#2D2D2D" }}>
                      {p.cantidad}x {nombreLinea(p.formulas?.nombre, p.presentacion_nombre)}
                    </span>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {p.numero_pedido && <span className="font-inter text-xs" style={{ color: "#C0C0B0" }}>#{p.numero_pedido}</span>}
                      <span className="font-inter text-xs" style={{ color: "#C0C0B0" }}>
                        {formatDateShort(p.dia_entrega)}
                      </span>
                    </div>
                  </div>
                  {p.token && (
                    <div className="flex items-center justify-between mt-3 pt-3" style={{ borderTop: "1px solid rgba(0,0,0,0.04)" }}>
                      {feedbackTokens.has(p.token) ? (
                        <>
                          <span className="font-inter text-xs flex items-center gap-1" style={{ color: VERDE }}>
                            <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                            Retroalimentación enviada
                          </span>
                          <span className="font-inter text-xs" style={{ color: "#C0C0B0" }}>Gracias</span>
                        </>
                      ) : (
                        <>
                          <span className="font-inter text-xs" style={{ color: "#6DBF67" }}>Entregado</span>
                          <span className="font-inter text-xs flex items-center gap-1" style={{ color: VERDE }}>
                            Cuéntanos tu experiencia
                            <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="9 18 15 12 9 6" /></svg>
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* ── Concierge: Tu ritual + Recomendado + Actividad ── */}
        <ConciergeSection
          miembro={miembro}
          pedidos={pedidosVisibles}
          formulas={formulas}
          onReservar={(formulaId) => { setShowReserva(true); }}
        />

        {/* ── Tabs ── */}
        <div className="mx-5 mb-4 flex gap-1 rounded-xl p-1" style={{ background: "rgba(74,94,58,0.04)" }}>
          {(["historial", "perfil"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className="flex-1 rounded-lg py-3.5 font-inter text-xs font-medium transition-all duration-200"
              style={{
                background: tab === t ? "#fff" : "transparent",
                color: tab === t ? "#1A1A1A" : "#9A9A8A",
                boxShadow: tab === t ? "0 1px 4px rgba(0,0,0,0.06)" : "none",
              }}
            >
              {t === "historial" ? "Historial" : "Mi perfil"}
            </button>
          ))}
        </div>

        <div style={{ animation: "lumoFadeIn 0.3s ease both" }} key={tab}>
          {tab === "historial" && (
            <HistorialTab
              pedidos={pedidosHistorial}
              movimientos={movimientos}
              feedbackTokens={feedbackTokens}
              onRepetir={(token) => {
                const grupo = groupByToken(pedidosVisibles.filter((p) => (p.token ?? p.id) === token))[0];
                if (grupo) repetirPedido(grupo);
              }}
            />
          )}

          {tab === "perfil" && (
            <PerfilTab miembro={miembro} pedidos={pedidos} onLogout={onLogout} />
          )}
        </div>
      </main>

      <MiLumoFooter />

      {/* Aviso al repetir un pedido cuya fórmula ya no está disponible */}
      {repetirAviso && (
        <div className="fixed inset-x-0 bottom-0 z-50 px-5 pb-5 flex justify-center pointer-events-none">
          <div
            className="w-full max-w-md rounded-2xl px-4 py-3.5 flex items-start gap-3 pointer-events-auto"
            style={{
              background: "#fff",
              border: "1px solid rgba(184,134,11,0.16)",
              boxShadow: "0 4px 24px rgba(0,0,0,0.08)",
              animation: "lumoSlideUp 0.4s var(--spring) both",
            }}
          >
            <p className="font-inter text-[0.78rem] leading-relaxed flex-1" style={{ color: "#6B6B5E" }}>
              {repetirAviso}
            </p>
            <button
              onClick={() => setRepetirAviso("")}
              className="font-inter text-[0.75rem] spring-press flex-shrink-0"
              style={{ color: VERDE }}
            >
              Entendido
            </button>
          </div>
        </div>
      )}

      {regalo && !showReserva && !showRecarga && (
        <GiftPopup key={regalo.id} monto={Number(regalo.monto)} mensaje={regalo.mensaje} onClose={cerrarRegalo} />
      )}
      {!regalo && conAviso && !showReserva && !showRecarga && (
        <AvisoCancelacion
          key={idsAviso}
          dia={formatDateLabel(conAviso.dia_entrega)}
          detalle={grupoAviso.map((p) => `${p.cantidad}x ${nombreLinea(p.formulas?.nombre, p.presentacion_nombre)}`)}
          dinero={textoCancelacion(resumenCancelacion(movimientos, grupoAviso.map((p) => p.id)))}
          mensaje={conAviso.cancelado_mensaje ?? null}
          whatsapp={ajustes.whatsappLumo}
          onClose={cerrarAviso}
        />
      )}

      {/* Añadir Balance — solicitud por WhatsApp */}
      {showRecarga && (
        <RecargaModal miembro={miembro} precioRef={precioReferencia(formulas)} onClose={() => setShowRecarga(false)} />
      )}
    </div>
  );
}

/* ══════════════════════════════════════════════
   RESERVA FLOW — Full-screen 3-step experience
   Supports multiple formulas for the same day
   ══════════════════════════════════════════════ */
type ReservaLinea = { formulaId: string; presentacionId: string; cantidad: number };

/** Precio de la presentación principal del primer producto: guía para recargas. */
function precioReferencia(formulas: FormulaWithIngredients[]) {
  return Number(formulas[0]?.presentaciones[0]?.precio ?? 85);
}

// Momentos LUMO: sugerencias para elegir el próximo pedido. NO son packs
// semanales ni suscripciones — cada sugerencia prellena una sola entrega,
// y el flujo sigue teniendo exactamente una fecha por pedido.
// Las fórmulas se identifican por slug ("verde" | "rojo" | "tropical",
// según supabase-schema.sql) y el precio se calcula siempre desde
// formulas.precio, nunca hardcodeado. Una sugerencia solo se ofrece si
// TODAS sus fórmulas están en el catálogo cargado (`formulas`).
const MOMENTOS_LUMO: {
  id: string;
  nombre: string;
  copy: string;
  cta: string;
  composicion: { slug: string; cantidad: number }[];
}[] = [
  {
    id: "manana-fresca",
    nombre: "Mañana fresca",
    copy: "Perfil verde, fresco y ligero para empezar el día.",
    cta: "Elegir Verde Fresco",
    composicion: [{ slug: "verde", cantidad: 1 }],
  },
  {
    id: "antes-de-entrenar",
    nombre: "Antes de entrenar",
    copy: "Perfil frutal con betabel, pensado para acompañar tu rutina antes de entrenar.",
    cta: "Elegir Rojo Vital",
    composicion: [{ slug: "rojo", cantidad: 1 }],
  },
  {
    id: "perfil-tropical",
    nombre: "Perfil tropical",
    copy: "Perfil fresco, frutal y luminoso para una mañana más tropical.",
    cta: "Elegir Tropical Hydrate",
    composicion: [{ slug: "tropical", cantidad: 1 }],
  },
  {
    id: "trio-de-prueba",
    nombre: "Trío de prueba",
    copy: "Una forma simple de conocer los tres perfiles en una sola entrega.",
    cta: "Elegir trío",
    composicion: [
      { slug: "verde", cantidad: 1 },
      { slug: "rojo", cantidad: 1 },
      { slug: "tropical", cantidad: 1 },
    ],
  },
];

function MomentoIcon({ id, size, color }: { id: string; size: number; color: string }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: color, strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (id === "manana-fresca") {
    // Sol naciente
    return (
      <svg {...common}>
        <circle cx="12" cy="13" r="3.5" /><line x1="12" y1="5" x2="12" y2="7" />
        <line x1="5.6" y1="7.6" x2="7" y2="9" /><line x1="18.4" y1="7.6" x2="17" y2="9" />
        <line x1="3" y1="18" x2="21" y2="18" />
      </svg>
    );
  }
  if (id === "antes-de-entrenar") {
    // Pesa
    return (
      <svg {...common}>
        <line x1="3" y1="12" x2="21" y2="12" />
        <rect x="5" y="8.5" width="3" height="7" rx="1" /><rect x="16" y="8.5" width="3" height="7" rx="1" />
      </svg>
    );
  }
  if (id === "perfil-tropical") {
    // Gota
    return (
      <svg {...common}>
        <path d="M12 3.5c3.2 3.6 5.5 6.4 5.5 9.2a5.5 5.5 0 0 1-11 0c0-2.8 2.3-5.6 5.5-9.2z" />
      </svg>
    );
  }
  // Trío: tres círculos
  return (
    <svg {...common}>
      <circle cx="8" cy="14" r="3.2" /><circle cx="16" cy="14" r="3.2" /><circle cx="12" cy="8" r="3.2" />
    </svg>
  );
}

function MomentosLumoSection({
  formulas,
  onElegir,
}: {
  formulas: FormulaWithIngredients[];
  onElegir: (lineas: ReservaLinea[]) => void;
}) {
  // Secundario respecto a las cards de fórmula: la fila arranca colapsada y
  // solo al abrir un momento se revela la sugerencia. Tres de los cuatro
  // momentos son una sola botella, así que aquí aportan encuadre, no una
  // opción distinta a la de arriba; el trío sí suma algo nuevo y por eso
  // ocupa la fila completa.
  const [abierto, setAbierto] = useState<string | null>(null);

  const resueltos = MOMENTOS_LUMO.map((momento) => {
    const items = momento.composicion.map((c) => ({
      cantidad: c.cantidad,
      formula: formulas.find((f) => f.slug === c.slug && f.estado === "disponible") ?? null,
    }));
    const disponible = items.every((it) => it.formula !== null);
    const totalBotellas = momento.composicion.reduce((s, c) => s + c.cantidad, 0);
    const total = disponible
      ? items.reduce((s, it) => s + Number(it.formula!.presentaciones[0].precio) * it.cantidad, 0)
      : 0;
    return { momento, items, disponible, totalBotellas, total };
  }).filter((r) => r.disponible);

  if (resueltos.length === 0) return null;

  const simples = resueltos.filter((r) => r.items.length === 1);
  const trio = resueltos.find((r) => r.items.length > 1) ?? null;
  const activo = resueltos.find((r) => r.momento.id === abierto) ?? null;

  function Pildora({ r, destacado }: { r: (typeof resueltos)[number]; destacado?: boolean }) {
    const abiertoEste = abierto === r.momento.id;
    const acento = r.items[0].formula!.color_acento;
    return (
      <button
        onClick={() => setAbierto(abiertoEste ? null : r.momento.id)}
        aria-expanded={abiertoEste}
        className={`rounded-xl px-3 py-2.5 flex items-center gap-2 spring-press ${destacado ? "w-full justify-center" : "flex-1 justify-center"}`}
        style={{
          background: abiertoEste ? `${acento}0A` : "#fff",
          border: `1px solid ${abiertoEste ? `${acento}40` : "rgba(0,0,0,0.05)"}`,
          minHeight: 44,
          transition: "background 200ms ease-out, border-color 200ms ease-out",
        }}
      >
        <MomentoIcon id={r.momento.id} size={15} color={abiertoEste ? acento : "#A0A090"} />
        <span
          className="font-inter text-[0.72rem] truncate"
          style={{ color: abiertoEste ? "#1A1A1A" : "#8A8A7A" }}
        >
          {r.momento.nombre}
        </span>
      </button>
    );
  }

  return (
    <div className="mt-8">
      <div className="h-px mb-5" style={{ background: "linear-gradient(90deg, transparent, rgba(0,0,0,0.06), transparent)" }} />

      <p className="font-inter text-[0.65rem] tracking-[0.1em] uppercase mb-1" style={{ color: "#B5B5A5" }}>
        Elige por momento
      </p>
      <p className="font-inter text-[0.75rem] mb-3.5" style={{ color: "#9A9A8A" }}>
        Sugerencias simples para elegir tu próximo LUMO.
      </p>

      {trio && (
        <div className="mb-2.5">
          <Pildora r={trio} destacado />
        </div>
      )}

      {simples.length > 0 && (
        <div className="flex gap-2">
          {simples.map((r) => (
            <Pildora key={r.momento.id} r={r} />
          ))}
        </div>
      )}

      {activo && (
        <div
          className="rounded-2xl mt-2.5 overflow-hidden"
          style={{
            background: "#fff",
            border: `1px solid ${activo.items[0].formula!.color_acento}22`,
            animation: "lumoFadeUp 0.3s ease both",
          }}
        >
          <div
            className="h-[2px] w-full"
            style={{
              background:
                activo.items.length > 1
                  ? `linear-gradient(90deg, ${activo.items.map((it) => `${it.formula!.color_acento}55`).join(", ")})`
                  : `linear-gradient(90deg, ${activo.items[0].formula!.color_acento}18, ${activo.items[0].formula!.color_acento}55, ${activo.items[0].formula!.color_acento}18)`,
            }}
          />
          <div className="p-5">
            <p className="font-inter text-[0.72rem] mb-2" style={{ color: activo.items[0].formula!.color_acento }}>
              {activo.items.map((it) => it.formula!.nombre).join(" · ")}
            </p>
            <p className="font-inter text-[0.78rem] leading-relaxed mb-4" style={{ color: "#8A8A7A" }}>
              {activo.momento.copy}
            </p>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="font-inter text-[0.75rem]" style={{ color: "#1A1A1A" }}>
                {activo.totalBotellas} LUMO · ${activo.total.toLocaleString("es-MX")}
                {activo.items.length > 1 && (
                  <span className="block font-inter text-[0.7rem] mt-0.5" style={{ color: "#B5B5A5" }}>
                    En una sola entrega
                  </span>
                )}
              </p>
              <button
                onClick={() =>
                  onElegir(activo.items.map((it) => ({ formulaId: it.formula!.id, presentacionId: it.formula!.presentaciones[0].id, cantidad: it.cantidad })))
                }
                className="rounded-xl px-5 font-inter text-[0.78rem] font-medium spring-press flex-1 sm:flex-none"
                style={{
                  background: `${activo.items[0].formula!.color_acento}0A`,
                  color: activo.items[0].formula!.color_acento,
                  border: `1px solid ${activo.items[0].formula!.color_acento}22`,
                  minHeight: 44,
                }}
              >
                {activo.momento.cta}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ReservaFlow({
  miembro,
  formulas,
  balance,
  prefill,
  onClose,
  onSuccess,
}: {
  miembro: Miembro;
  formulas: FormulaWithIngredients[];
  balance: number;
  /** Líneas precargadas al repetir un pedido anterior. Solo define el
   *  punto de partida: el flujo sigue siendo el mismo y el usuario puede
   *  volver al paso 1 y editarlo todo. Nunca precarga la fecha. */
  prefill?: ReservaLinea[] | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(prefill && prefill.length > 0 ? 2 : 1);
  const [lineas, setLineas] = useState<ReservaLinea[]>(prefill ?? []);
  const [packMsg, setPackMsg] = useState(false);
  const [diaEntrega, setDiaEntrega] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [showRecarga, setShowRecarga] = useState(false);
  const [capacidadDiaria, setCapacidadDiaria] = useState<number | null>(null);
  const [whatsappLumo, setWhatsappLumo] = useState(CONFIG_DEFAULTS.whatsappLumo);
  const [diasActivos, setDiasActivos] = useState<number[] | undefined>(undefined);
  const { config: reglas } = useConfig();
  const [pedidosPorDia, setPedidosPorDia] = useState<Record<string, number>>({});
  const [porDiaProducto, setPorDiaProducto] = useState<Record<string, Record<string, number>>>({});

  useEffect(() => {
    (async () => {
      const conf = await fetchConfig();
      setCapacidadDiaria(conf.capacidadDiaria);
      setDiasActivos(conf.diasEntrega);
      setWhatsappLumo(conf.whatsappLumo);
      const res = await memberFetch("/api/mi-lumo/disponibilidad");
      if (res.ok) {
        const disponibilidad = await res.json();
        setPedidosPorDia(disponibilidad.porDia);
        setPorDiaProducto(disponibilidad.porDiaProducto ?? {});
      }
    })();
  }, []);

  const detalle = (l: ReservaLinea) => {
    const producto = formulas.find((f) => f.id === l.formulaId);
    const pres = producto?.presentaciones.find((x) => x.id === l.presentacionId);
    return { producto, pres, color: producto?.color_acento ?? VERDE, nombre: nombreLinea(producto?.nombre, pres?.nombre) };
  };
  const total = lineas.reduce((s, l) => s + Number(detalle(l).pres?.precio ?? 0) * l.cantidad, 0);
  const alcanza = balance >= total;
  const deliveryDays = getNextDeliveryDays(diasActivos).map((d) => {
    const cerrado = d.disponible && !entregaAbierta(d.value, reglas.diasEntrega, reglas.horaLimiteCambios);
    return { ...d, cerrado, disponible: d.disponible && !cerrado };
  });
  const totalBotellas = lineas.reduce((s, l) => s + l.cantidad, 0);
  const lugares = (lista: ReservaLinea[]) => lista.reduce((s, l) => s + Number(detalle(l).pres?.cupo ?? 1) * l.cantidad, 0);

  function addFormula(formulaId: string, presentacionId: string) {
    const misma = (l: ReservaLinea) => l.formulaId === formulaId && l.presentacionId === presentacionId;
    if (lineas.some(misma)) {
      setLineas(lineas.map((l) => misma(l) ? { ...l, cantidad: l.cantidad + 1 } : l));
    } else {
      setLineas([...lineas, { formulaId, presentacionId, cantidad: 1 }]);
    }
  }

  function elegirPack(lineasPack: ReservaLinea[]) {
    setLineas(lineasPack);
    setPackMsg(true);
    setStep(2);
  }

  function removeFormula(formulaId: string, presentacionId: string) {
    const misma = (l: ReservaLinea) => l.formulaId === formulaId && l.presentacionId === presentacionId;
    setLineas(lineas.map((l) => misma(l) ? { ...l, cantidad: l.cantidad - 1 } : l).filter((l) => l.cantidad > 0));
  }

  /** "completo" también cuando lo elegido ya no cabe ese día. */
  function getAvailability(day: string): "disponible" | "pocos" | "completo" {
    for (const l of lineas) {
      const tope = detalle(l).producto?.cupo_diario;
      if (!tope) continue;
      const delProducto = lugares(lineas.filter((x) => x.formulaId === l.formulaId));
      if ((porDiaProducto[day]?.[l.formulaId] ?? 0) + delProducto > tope) return "completo";
    }
    if (!capacidadDiaria) return "disponible";
    const remaining = capacidadDiaria - (pedidosPorDia[day] ?? 0);
    if (remaining <= 0 || lugares(lineas) > remaining) return "completo";
    if (remaining <= Math.ceil(capacidadDiaria * 0.25)) return "pocos";
    return "disponible";
  }

  async function handleConfirm() {
    setSaving(true);
    setError("");
    try {
      const res = await memberFetch("/api/mi-lumo/pedido", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dia_entrega: diaEntrega,
          lineas: lineas.map((l) => ({ formula_id: l.formulaId, presentacion_id: l.presentacionId, cantidad: l.cantidad })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.error?.includes("Balance insuficiente")) {
          setError("Tu Balance LUMO no es suficiente para confirmar esta reserva.");
        } else if (data.error?.includes("llenarse") || data.error?.includes("quedan")) {
          setError(data.error);
        } else {
          setError(data.error || "No pudimos confirmar tu reserva. Intenta nuevamente en unos segundos.");
        }
        setSaving(false);
        return;
      }
      setSuccess(true);
    } catch {
      setError("No pudimos confirmar tu reserva. Intenta nuevamente en unos segundos.");
      setSaving(false);
    }
  }

  const stepLabels = ["Elige tus fórmulas", "Elige tu mañana", "Confirmar reserva"];

  if (success) {
    const newBalance = balance - total;
    return (
      <div className="min-h-screen flex flex-col relative overflow-hidden" style={{ background: CREAM, overscrollBehavior: "none" }}>
        {/* Botanical background with cream fade */}
        <div className="absolute inset-0 pointer-events-none" style={{ animation: "lumoFadeUp 1.5s ease 0.1s both" }}>
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: "url(/lumo_confirmation_plant_shadow_background.png)",
              backgroundSize: "cover",
              backgroundPosition: "center",
              opacity: 0.06,
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background: `radial-gradient(ellipse at center, ${CREAM}00 0%, ${CREAM}88 45%, ${CREAM}dd 70%, ${CREAM} 100%)`,
            }}
          />
        </div>

        <div className="flex-1 flex flex-col items-center justify-center px-6 relative z-10">
          <div style={{ animation: "lumoFadeUp 0.8s ease both" }} className="text-center max-w-sm md:max-w-md">
            <div
              className="w-16 h-16 rounded-full mx-auto mb-5 flex items-center justify-center"
              style={{
                background: `${VERDE}0A`,
                border: `1px solid ${VERDE}15`,
                animation: "lumoScaleIn 0.6s var(--spring) both",
              }}
            >
              <svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke={VERDE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" style={{ strokeDasharray: 20, strokeDashoffset: 20, animation: "checkStroke 0.6s ease 0.3s forwards" }} />
              </svg>
            </div>

            <h2
              className="font-cormorant font-light text-2xl mb-1.5"
              style={{ color: "#1A1A1A", animation: "lumoFadeUp 0.6s ease 0.4s both" }}
            >
              Tu LUMO está reservado
            </h2>
            <p
              className="font-inter text-[0.8rem] mb-6"
              style={{ color: "#8A8A7A", animation: "lumoFadeUp 0.6s ease 0.5s both" }}
            >
              Lo prepararemos la mañana de tu entrega.
            </p>

            <div
              className="rounded-2xl overflow-hidden text-left mb-6"
              style={{
                background: "#fff",
                boxShadow: "0 2px 16px rgba(0,0,0,0.04)",
                border: "1px solid rgba(74,94,58,0.08)",
                animation: "lumoFadeUp 0.6s ease 0.6s both",
              }}
            >
              <div className="h-[2px]" style={{ background: `linear-gradient(90deg, ${VERDE}30, ${VERDE}60, ${VERDE}30)` }} />
              <div className="p-5">
                {lineas.map((linea) => {
                  const d = detalle(linea);
                  return (
                    <div key={linea.presentacionId} className="flex items-center gap-3 mb-2 last:mb-0">
                      <div className="w-2.5 h-2.5 rounded-full" style={{ background: d.color }} />
                      <span className="font-cormorant font-light text-lg" style={{ color: "#1A1A1A" }}>
                        {linea.cantidad}x {d.nombre}
                      </span>
                    </div>
                  );
                })}
                <div className="h-px my-3" style={{ background: "rgba(0,0,0,0.04)" }} />
                <p className="font-inter text-[0.8rem] flex items-center gap-1.5" style={{ color: "#6B6B5E" }}>
                  <CalendarIcon size={13} color="#9A9A8A" />
                  {formatDate(diaEntrega)}
                </p>
              </div>
            </div>

            <div
              className="flex items-center justify-center gap-2 mb-8"
              style={{ animation: "lumoFadeUp 0.6s ease 0.7s both" }}
            >
              <DropIcon size={13} color={VERDE} />
              <span className="font-inter text-[0.8rem]" style={{ color: "#8A8A7A" }}>
                Balance: <span style={{ color: "#B0B0A0", textDecoration: "line-through" }}>${balance.toLocaleString("es-MX")}</span>
                {" → "}
                <span className="font-medium" style={{ color: "#1A1A1A" }}>${newBalance.toLocaleString("es-MX")}</span>
              </span>
            </div>

            <button
              onClick={onSuccess}
              className="w-full rounded-2xl py-3.5 font-inter text-sm font-medium spring-press"
              style={{ background: VERDE, color: CREAM, animation: "lumoFadeUp 0.6s ease 0.8s both" }}
            >
              Volver a Mi LUMO
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ background: CREAM, overscrollBehavior: "none" }}>
      {/* Top bar */}
      <div className="sticky top-0 z-40 px-5 py-3.5 flex items-center justify-between" style={{ background: "rgba(244,239,231,0.92)", backdropFilter: "blur(20px)", borderBottom: "1px solid rgba(0,0,0,0.04)" }}>
        <button onClick={step === 1 ? onClose : () => { setPackMsg(false); setStep((step - 1) as 1 | 2); }} className="font-inter text-[0.8rem] spring-press flex items-center gap-1.5" style={{ color: "#9A9A8A" }}>
          <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="15 18 9 12 15 6" /></svg>
          {step === 1 ? "Mi LUMO" : "Atrás"}
        </button>
        <span className="font-inter text-[0.65rem] tracking-[0.08em] uppercase" style={{ color: "#B5B5A5" }}>
          Paso {step} de 3
        </span>
      </div>

      <div className="max-w-2xl mx-auto w-full">
      {/* Step indicator */}
      <div className="px-5 pt-5 pb-2">
        <div className="flex gap-2 mb-4">
          {[1, 2, 3].map((s) => (
            <div key={s} className="flex-1 h-[2px] rounded-full transition-all duration-300" style={{ background: s <= step ? VERDE : `${VERDE}15` }} />
          ))}
        </div>
        <h2
          className="font-cormorant font-light text-[1.4rem]"
          style={{ color: "#1A1A1A", letterSpacing: "-0.01em", animation: "lumoFadeUp 0.4s ease both" }}
          key={`step-title-${step}`}
        >
          {stepLabels[step - 1]}
        </h2>
      </div>

      {/* Step content */}
      <div className="flex-1 px-5 pb-8">
        {step === 1 && (
          <div className="pt-4" style={{ animation: "lumoFadeUp 0.4s ease both" }}>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {formulas.map((f, i) => (
              <FormulaCard
                key={f.id}
                formula={f}
                lineas={lineas.filter((l) => l.formulaId === f.id)}
                delay={i * 0.06}
                onAdd={(presentacionId) => addFormula(f.id, presentacionId)}
                onRemove={(presentacionId) => removeFormula(f.id, presentacionId)}
              />
            ))}
            {lineas.length > 0 && (
              <div className="md:col-span-2 lg:col-span-3" style={{ animation: "lumoFadeUp 0.3s ease both" }}>
                <div className="rounded-xl p-3.5 mb-3 flex items-center justify-between" style={{ background: "#fff", border: `1px solid ${VERDE}12`, boxShadow: "0 1px 6px rgba(0,0,0,0.03)" }}>
                  <span className="font-inter text-[0.75rem]" style={{ color: "#8A8A7A" }}>
                    {lineas.length} {lineas.length === 1 ? "producto" : "productos"} · {totalBotellas} {totalBotellas === 1 ? "pieza" : "piezas"}
                  </span>
                  <span className="font-cormorant font-light text-lg" style={{ color: "#1A1A1A" }}>
                    ${total.toLocaleString("es-MX")}
                  </span>
                </div>
                <button
                  onClick={() => { setPackMsg(false); setStep(2); }}
                  className="w-full rounded-2xl py-3.5 font-inter text-sm font-medium spring-press"
                  style={{ background: VERDE, color: CREAM }}
                >
                  Continuar
                </button>
              </div>
            )}
          </div>

          <MomentosLumoSection formulas={formulas} onElegir={elegirPack} />
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-4 pt-4" style={{ animation: "lumoFadeUp 0.4s ease both" }}>
            {packMsg && (
              <div
                className="rounded-xl px-4 py-3"
                style={{ background: "rgba(74,94,58,0.05)", border: "1px solid rgba(74,94,58,0.1)", animation: "lumoFadeUp 0.4s ease both" }}
              >
                <p className="font-inter text-[0.78rem]" style={{ color: "#4A5E3A" }}>
                  Listo. Ahora elige la fecha de entrega.
                </p>
              </div>
            )}
            <p className="font-inter text-[0.75rem]" style={{ color: "#9A9A8A" }}>
              Cada lote se prepara temprano y con cupo limitado.
            </p>

            {/* Selected formulas summary */}
            <div className="rounded-xl p-3 flex flex-wrap gap-2" style={{ background: "#fff", border: "1px solid rgba(0,0,0,0.04)" }}>
              {lineas.map((l) => {
                const d = detalle(l);
                return (
                  <span key={l.presentacionId} className="flex items-center gap-1.5 font-inter text-[0.75rem] px-2.5 py-1 rounded-full" style={{ background: `${d.color}08`, color: "#2D2D2D", border: `1px solid ${d.color}18` }}>
                    <span className="w-2 h-2 rounded-full" style={{ background: d.color }} />
                    {l.cantidad}x {d.nombre}
                  </span>
                );
              })}
            </div>

            {capacidadDiaria && lugares(lineas) > capacidadDiaria ? (
              <p className="font-inter text-[0.8rem]" style={{ color: ROJO }}>
                Tu selección es más grande que lo que preparamos en un día. Quita algunas piezas para elegir fecha.
              </p>
            ) : null}
            {deliveryDays.length > 0 && deliveryDays.every((d) => d.disponible === false || getAvailability(d.value) === "completo") && (
              <div className="rounded-2xl p-4 flex items-start gap-3" style={{ background: "rgba(184,134,11,0.05)", border: "1px solid rgba(184,134,11,0.12)" }}>
                <div className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0" style={{ background: "rgba(184,134,11,0.1)" }}>
                  <ClockIcon size={14} color={TROPICAL} />
                </div>
                <div>
                  <p className="font-inter text-[0.8rem] font-medium" style={{ color: "#1A1A1A" }}>Los próximos días ya están completos.</p>
                  <p className="font-inter text-[0.75rem] mt-0.5" style={{ color: "#8A8A7A" }}>
                    Escríbenos por WhatsApp y te avisamos en cuanto haya cupo.{" "}
                    <a
                      href={buildWhatsAppUrl(whatsappLumo, "Hola LUMO 🍃 Me gustaría saber cuándo hay cupo disponible para reservar.")}
                      target="_blank"
                      rel="noopener"
                      style={{ color: VERDE, textDecoration: "underline" }}
                    >
                      Escribir
                    </a>
                  </p>
                </div>
              </div>
            )}

            {/* Dates */}
            <p className="font-inter text-xs mb-3" style={{ color: "#8A8A7A" }}>
              Las reservas cierran a las {formatHoraLimite(reglas.horaLimiteCambios)} del día anterior.
            </p>
            <div className="flex flex-col gap-2.5">
              {deliveryDays.map((d, i) => {
                const noDisponible = d.disponible === false;
                const avail = noDisponible ? null : getAvailability(d.value);
                const isCompleto = avail === "completo";
                const isDisabled = noDisponible || isCompleto;
                const isSelected = diaEntrega === d.value;
                return (
                  <button
                    key={d.value}
                    onClick={() => !isDisabled && setDiaEntrega(d.value)}
                    disabled={isDisabled}
                    className="rounded-2xl p-4 text-left flex items-center justify-between transition-all duration-200 spring-press disabled:opacity-40 relative overflow-hidden"
                    style={{
                      background: noDisponible ? "#FAFAF8" : "#fff",
                      border: `1px solid ${isSelected ? `${VERDE}40` : "rgba(0,0,0,0.04)"}`,
                      boxShadow: isSelected ? `0 4px 20px ${VERDE}10` : "0 1px 4px rgba(0,0,0,0.02)",
                      animation: "lumoFadeUp 0.3s ease both",
                      animationDelay: `${i * 0.04}s`,
                    }}
                  >
                    {isSelected && (
                      <div className="absolute left-0 top-3 bottom-3 w-[3px] rounded-full" style={{ background: VERDE, animation: "lumoFadeUp 0.2s ease both" }} />
                    )}
                    <div className={isSelected ? "pl-2" : ""} style={{ transition: "padding 0.2s ease" }}>
                      <p className="font-cormorant font-light text-[1.1rem]" style={{ color: isDisabled ? "#B0B0A0" : "#1A1A1A" }}>
                        {d.dayLabel}
                      </p>
                      <p className="font-inter text-[0.7rem] flex items-center gap-1 mt-0.5" style={{ color: "#9A9A8A" }}>
                        <ClockIcon size={11} color="#9A9A8A" /> {d.fullLabel}
                      </p>
                    </div>
                    <span
                      className="font-inter text-[0.65rem] px-2.5 py-1 rounded-full"
                      style={{
                        background: noDisponible ? "rgba(0,0,0,0.03)" : isCompleto ? "rgba(122,32,48,0.06)" : avail === "pocos" ? "rgba(184,134,11,0.06)" : `${VERDE}08`,
                        color: noDisponible ? "#B0B0A0" : isCompleto ? ROJO : avail === "pocos" ? TROPICAL : VERDE,
                      }}
                    >
                      {d.cerrado ? "Cerrado" : noDisponible ? "No disponible" : isCompleto ? "Completo" : avail === "pocos" ? "Últimos lugares" : "Disponible"}
                    </span>
                  </button>
                );
              })}
            </div>

            {diaEntrega && getAvailability(diaEntrega) !== "completo" && (
              <button
                onClick={() => setStep(3)}
                className="w-full rounded-2xl py-3.5 font-inter text-sm font-medium spring-press mt-2"
                style={{ background: VERDE, color: CREAM, animation: "lumoFadeUp 0.3s ease both" }}
              >
                Continuar
              </button>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col gap-5 pt-4" style={{ animation: "lumoFadeUp 0.4s ease both" }}>
            <div
              className="rounded-2xl overflow-hidden relative"
              style={{ background: "#fff", boxShadow: "0 2px 16px rgba(0,0,0,0.04)", border: "1px solid rgba(74,94,58,0.08)" }}
            >
              <div className="h-[2px]" style={{ background: `linear-gradient(90deg, ${VERDE}30, ${VERDE}60, ${VERDE}30)` }} />
              <div className="absolute top-0 right-0 w-32 h-32 rounded-full pointer-events-none" style={{ background: VERDE, opacity: 0.03, transform: "translate(30%, -30%)", filter: "blur(20px)" }} />

              <div className="p-5">
                <p className="font-inter text-[0.6rem] tracking-[0.14em] uppercase mb-4" style={{ color: "#9A9A8A" }}>Tu reserva</p>

                {lineas.map((linea) => {
                  const d = detalle(linea);
                  return (
                    <div key={linea.presentacionId} className="flex items-center gap-3 mb-3 last:mb-0">
                      <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: `${d.color}08` }}>
                        <BottleIcon size={18} color={d.color} />
                      </div>
                      <div>
                        <p className="font-cormorant font-light text-[1.1rem]" style={{ color: "#1A1A1A" }}>
                          {d.producto?.nombre}
                        </p>
                        <p className="font-inter text-[0.7rem]" style={{ color: "#9A9A8A" }}>
                          {linea.cantidad} × {d.pres?.nombre}
                        </p>
                      </div>
                    </div>
                  );
                })}
                <div className="h-px my-4" style={{ background: "rgba(0,0,0,0.04)" }} />

                <div className="flex items-center gap-2 mb-4">
                  <CalendarIcon size={13} color="#9A9A8A" />
                  <span className="font-inter text-[0.8rem]" style={{ color: "#1A1A1A" }}>
                    {formatDate(diaEntrega)}
                  </span>
                </div>

                <div className="rounded-xl p-3.5" style={{ background: `${VERDE}06` }}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <DropIcon size={13} color={VERDE} />
                      <span className="font-inter text-[0.7rem]" style={{ color: "#8A8A7A" }}>Balance LUMO</span>
                    </div>
                    <div className="text-right">
                      <span className="font-inter text-[0.8rem]" style={{ color: "#B0B0A0", textDecoration: "line-through" }}>
                        ${balance.toLocaleString("es-MX")}
                      </span>
                      <span className="font-inter text-[0.8rem] font-medium ml-2" style={{ color: alcanza ? "#1A1A1A" : ROJO }}>
                        ${(balance - total).toLocaleString("es-MX")}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {!alcanza && (
              <div className="rounded-2xl p-4 text-center" style={{ background: "rgba(122,32,48,0.03)", border: "1px solid rgba(122,32,48,0.08)" }}>
                <p className="font-inter text-[0.8rem] mb-3" style={{ color: ROJO }}>
                  Tu Balance LUMO no es suficiente para confirmar esta reserva.
                </p>
                <button
                  onClick={() => setShowRecarga(true)}
                  className="font-inter text-[0.8rem] font-medium spring-press px-5 py-2 rounded-xl"
                  style={{ background: `${VERDE}08`, color: VERDE, border: `1px solid ${VERDE}15` }}
                >
                  Añadir balance
                </button>
              </div>
            )}

            {error && (
              <div className="rounded-2xl p-4 text-center" style={{ background: "rgba(122,32,48,0.03)", border: "1px solid rgba(122,32,48,0.08)", animation: "lumoShake 0.4s ease" }}>
                <p className="font-inter text-[0.8rem] mb-2" style={{ color: ROJO }}>{error}</p>
                {(error.includes("llenarse") || error.includes("quedan")) && (
                  <button
                    onClick={() => { setError(""); setDiaEntrega(""); setStep(2); }}
                    className="font-inter text-[0.75rem] font-medium spring-press px-4 py-1.5 rounded-xl"
                    style={{ background: `${VERDE}08`, color: VERDE, border: `1px solid ${VERDE}15` }}
                  >
                    Elegir otra fecha
                  </button>
                )}
              </div>
            )}

            <button
              onClick={handleConfirm}
              disabled={saving || !alcanza}
              className="w-full rounded-2xl py-4 font-inter text-sm font-medium spring-press disabled:opacity-40 transition-all"
              style={{ background: VERDE, color: CREAM }}
            >
              {saving ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white" style={{ animation: "lumoSpin 0.6s linear infinite" }} />
                  Confirmando…
                </span>
              ) : `Confirmar reserva · $${total.toLocaleString("es-MX")}`}
            </button>

            <p className="font-inter text-[0.7rem] text-center" style={{ color: "#B5B5A5" }}>
              Lo preparamos la mañana de tu entrega.
            </p>
          </div>
        )}
      </div>

      </div>
      {showRecarga && <RecargaModal miembro={miembro} precioRef={precioReferencia(formulas)} onClose={() => setShowRecarga(false)} />}
    </div>
  );
}

/* ── Formula card (premium editorial, multi-select) ── */
function FormulaCard({ formula, lineas, delay, onAdd, onRemove }: {
  formula: FormulaWithIngredients;
  /** Lo que ya está en el carrito de este producto, por tamaño. */
  lineas: ReservaLinea[];
  delay: number;
  onAdd: (presentacionId: string) => void;
  onRemove: (presentacionId: string) => void;
}) {
  const [elegida, setElegida] = useState(lineas[0]?.presentacionId ?? formula.presentaciones[0].id);
  const pres = formula.presentaciones.find((x) => x.id === elegida) ?? formula.presentaciones[0];
  const cantidad = lineas.find((l) => l.presentacionId === pres.id)?.cantidad ?? 0;
  const color = formula.color_acento;
  const selected = lineas.length > 0;
  const agotado = formula.estado !== "disponible";
  const bottleImg = formula.imagen_url;
  return (
    <div
      className="rounded-2xl text-left relative overflow-hidden transition-all duration-200"
      style={{
        background: "#fff",
        opacity: agotado ? 0.6 : 1,
        border: `1px solid ${selected ? `${color}30` : "rgba(0,0,0,0.04)"}`,
        boxShadow: selected ? `0 2px 16px ${color}08` : "0 1px 4px rgba(0,0,0,0.02)",
        animation: "lumoFadeUp 0.45s ease both",
        animationDelay: `${delay}s`,
      }}
    >
      {/* Top accent line */}
      <div className="h-[2px] transition-all duration-200" style={{ background: selected ? `linear-gradient(90deg, ${color}40, ${color}80, ${color}40)` : `linear-gradient(90deg, ${color}10, ${color}20, ${color}10)` }} />

      <div className="p-4 relative">
        {/* Color accent — subtle halo top-right */}
        <div className="absolute top-0 right-0 w-24 h-24 rounded-full pointer-events-none" style={{ background: color, opacity: 0.04, transform: "translate(30%, -40%)", filter: "blur(16px)" }} />

        <div className="relative z-10 flex gap-3">
          {/* Bottle image */}
          {bottleImg && (
            <div className="flex-shrink-0 flex items-center justify-center" style={{ width: 56 }}>
              <img
                src={bottleImg}
                alt={formula.nombre}
                className="object-contain drop-shadow-sm"
                style={{ height: 80, width: "auto", opacity: 0.92 }}
              />
            </div>
          )}

          {/* Content */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: color }} />
              <h3 className="font-cormorant font-light text-[1.15rem] truncate" style={{ color: "#1A1A1A" }}>
                {formula.nombre}
              </h3>
            </div>

            {formula.ingredientes.length > 0 && (
              <p className="font-inter text-[0.7rem] mb-1.5" style={{ color: "#9A9A8A" }}>
                {formula.ingredientes.join(" · ")}
              </p>
            )}

            <p className="font-inter text-[0.7rem] italic mb-2.5" style={{ color: "#B0B0A0" }}>
              {formula.descripcion}
            </p>

            {formula.presentaciones.length > 1 && !agotado && (
              <div className="flex flex-wrap gap-1.5 mb-2.5">
                {formula.presentaciones.map((x) => {
                  const enCarrito = lineas.find((l) => l.presentacionId === x.id)?.cantidad ?? 0;
                  return (
                    <button key={x.id} onClick={() => setElegida(x.id)} aria-pressed={x.id === pres.id}
                      className="font-inter text-[0.65rem] px-2.5 py-1 rounded-full spring-press"
                      style={{ background: x.id === pres.id ? `${color}12` : "transparent", color: x.id === pres.id ? color : "#9A9A8A", border: `1px solid ${x.id === pres.id ? `${color}40` : "rgba(0,0,0,0.08)"}` }}>
                      {x.nombre}{enCarrito > 0 ? ` · ${enCarrito}` : ""}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between">
              <span className="font-inter text-[0.7rem]" style={{ color: "#9A9A8A" }}>
                ${pres.precio}{formula.presentaciones.length === 1 ? ` · ${pres.nombre}` : ""}
              </span>

              {agotado ? (
                <span className="font-inter text-[0.7rem] px-3.5 py-1.5 rounded-full" style={{ background: "rgba(0,0,0,0.04)", color: "#9A9A8A" }}>Agotado</span>
              ) : cantidad > 0 ? (
                <div className="flex items-center gap-2">
                  <button onClick={() => onRemove(pres.id)} className="w-8 h-8 rounded-xl flex items-center justify-center spring-press" style={{ background: `${color}06`, border: `1px solid ${color}12` }}>
                    <span style={{ color, fontSize: "1.1rem" }}>−</span>
                  </button>
                  <span className="font-cormorant font-light text-lg w-6 text-center" style={{ color: "#1A1A1A" }}>{cantidad}</span>
                  <button onClick={() => onAdd(pres.id)} className="w-8 h-8 rounded-xl flex items-center justify-center spring-press" style={{ background: `${color}06`, border: `1px solid ${color}12` }}>
                    <span style={{ color, fontSize: "1.1rem" }}>+</span>
                  </button>
                </div>
              ) : (
                <button onClick={() => onAdd(pres.id)} className="font-inter text-[0.7rem] px-3.5 py-1.5 rounded-full spring-press" style={{ background: `${color}06`, color, border: `1px solid ${color}12` }}>
                  Agregar
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {selected && (
        <div className="absolute top-3 right-3 w-5 h-5 rounded-full flex items-center justify-center" style={{ background: color }}>
          <svg width={10} height={10} viewBox="0 0 12 12" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round">
            <path d="M2 6L5 9L10 3" />
          </svg>
        </div>
      )}
    </div>
  );
}

/* ── Recarga placeholder modal ── */
// Packs de Balance LUMO: solo presentación. No son planes ni suscripciones,
// no prometen descuento y no generan ningún movimiento_balance por sí solos —
// siguen siendo una solicitud de recarga que se confirma por WhatsApp.
const PACKS = [
  { nombre: "Pack 3", botellas: 3, frase: "Para probar la semana" },
  { nombre: "Pack 5", botellas: 5, frase: "Para mantener tu ritmo" },
  { nombre: "Pack 10", botellas: 10, frase: "Para tener LUMO listo" },
];

function RecargaModal({ miembro, precioRef, onClose }: { miembro: Miembro; precioRef: number; onClose: () => void }) {
  const { config } = useConfig();
  const PACKS_BALANCE = PACKS.map((pk) => ({ ...pk, amount: pk.botellas * precioRef }));
  const [selected, setSelected] = useState<number | "otro" | null>(null);
  const [otroMonto, setOtroMonto] = useState("");
  const [sent, setSent] = useState(false);

  const montoOtro = Number(otroMonto);
  const montoFinal = selected === "otro" ? montoOtro : selected;
  const montoValido = !!montoFinal && montoFinal > 0;
  const otroNoMultiplo = selected === "otro" && montoOtro > 0 && montoOtro % precioRef !== 0;

  function solicitar() {
    if (!montoValido || !montoFinal) return;
    const pack = PACKS_BALANCE.find((pk) => pk.amount === selected);
    const mensaje = [
      "Hola, quiero añadir Balance LUMO.",
      "",
      `Nombre: ${miembro.nombre}`,
      `Código LUMO: ${miembro.codigo_miembro}`,
      ...(pack ? [`Pack: ${pack.nombre}`] : []),
      `Monto solicitado: $${montoFinal.toLocaleString("es-MX")}`,
      "",
      "Quedo pendiente para confirmar la recarga.",
    ].join("\n");
    window.open(buildWhatsAppUrl(config.whatsappLumo, mensaje), "_blank", "noopener");
    setSent(true);
  }

  if (sent) {
    return (
      <ModalOverlay onClose={onClose}>
        <div className="text-center py-3" style={{ animation: "lumoFadeUp 0.4s ease both" }}>
          <div
            className="w-14 h-14 rounded-full mx-auto mb-4 flex items-center justify-center"
            style={{ background: `${VERDE}10`, animation: "lumoScaleIn 0.5s var(--spring) both" }}
          >
            <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={VERDE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" style={{ strokeDasharray: 20, strokeDashoffset: 20, animation: "checkStroke 0.6s ease 0.2s forwards" }} />
            </svg>
          </div>
          <h2 className="font-cormorant font-light text-xl mb-2" style={{ color: "#2D2D2D" }}>
            Solicitud enviada
          </h2>
          <p className="font-inter text-xs leading-relaxed mb-6" style={{ color: "#8A8A7A" }}>
            Te responderemos por WhatsApp para confirmar la recarga.
          </p>
          <button
            onClick={onClose}
            className="w-full rounded-xl py-3.5 font-inter text-sm font-medium spring-press"
            style={{ background: VERDE, color: CREAM, minHeight: 44 }}
          >
            Cerrar
          </button>
        </div>
      </ModalOverlay>
    );
  }

  return (
    <ModalOverlay onClose={onClose}>
      <div className="text-center mb-6">
        <div className="w-14 h-14 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: `${VERDE}10` }}>
          <DropIcon size={22} color={VERDE} />
        </div>
        <h2 className="font-cormorant font-light text-xl mb-2" style={{ color: "#2D2D2D" }}>
          Añadir Balance LUMO
        </h2>
        <p className="font-inter text-xs leading-relaxed" style={{ color: "#8A8A7A" }}>
          Elige un monto para solicitar tu recarga por WhatsApp. Tu balance se actualizará cuando confirmemos la operación.
        </p>
      </div>

      <div className="flex flex-col gap-2.5 mb-2">
        {PACKS_BALANCE.map((pack, i) => {
          const active = selected === pack.amount;
          return (
            <button
              key={pack.amount}
              onClick={() => setSelected(pack.amount)}
              className="rounded-2xl p-4 flex items-center justify-between text-left spring-press"
              style={{
                background: active ? "rgba(74,94,58,0.06)" : "#fff",
                border: active ? `1px solid ${VERDE}55` : "1px solid rgba(0,0,0,0.06)",
                minHeight: 44,
                transition: "background 220ms ease-out, border-color 220ms ease-out",
                animation: "lumoFadeUp 0.5s ease both",
                animationDelay: `${0.04 * i}s`,
              }}
            >
              <div className="min-w-0">
                <p className="font-inter text-[0.7rem] tracking-[0.1em] uppercase mb-1" style={{ color: active ? VERDE : "#A0A090" }}>
                  {pack.nombre}
                </p>
                <p className="font-cormorant font-light text-[1.6rem] leading-none mb-1.5" style={{ color: "#1A1A1A" }}>
                  ${pack.amount.toLocaleString("es-MX")}
                </p>
                <p className="font-inter text-[0.72rem]" style={{ color: "#8A8A7A" }}>
                  {pack.botellas} LUMO · {pack.frase}
                </p>
              </div>
              <span
                className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 ml-4"
                style={{
                  border: `1px solid ${active ? VERDE : "rgba(0,0,0,0.10)"}`,
                  background: active ? VERDE : "transparent",
                  transition: "background 220ms ease-out, border-color 220ms ease-out",
                }}
              >
                {active && (
                  <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke={CREAM} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" style={{ strokeDasharray: 20, strokeDashoffset: 20, animation: "checkStroke 0.35s ease forwards" }} />
                  </svg>
                )}
              </span>
            </button>
          );
        })}

        <button
          onClick={() => setSelected("otro")}
          className="rounded-xl px-4 py-3 flex items-center justify-between spring-press mt-1"
          style={{
            background: "transparent",
            border: selected === "otro" ? `1px solid ${VERDE}33` : "1px solid rgba(0,0,0,0.05)",
            minHeight: 44,
            transition: "border-color 220ms ease-out",
          }}
        >
          <span className="font-inter text-[0.8rem]" style={{ color: selected === "otro" ? VERDE : "#8A8A7A" }}>
            Otra cantidad
          </span>
          <span className="font-inter text-xs" style={{ color: selected === "otro" ? VERDE : "#B5B5A5" }}>→</span>
        </button>
      </div>

      {selected === "otro" && (
        <div className="mb-4" style={{ animation: "lumoFadeUp 0.3s ease both" }}>
          <label htmlFor="monto-otro" className="font-inter text-xs block mb-1.5 mt-3" style={{ color: "#8A8A7A" }}>
            Monto a solicitar
          </label>
          <div className="flex items-center rounded-xl overflow-hidden" style={{ background: "#fff", border: "1px solid rgba(0,0,0,0.08)" }}>
            <span className="px-3 font-inter text-sm" style={{ color: "#A0A090" }}>$</span>
            <input
              id="monto-otro"
              type="number"
              min={1}
              inputMode="numeric"
              value={otroMonto}
              onChange={(e) => setOtroMonto(e.target.value)}
              placeholder="0"
              className="w-full py-3 pr-4 font-inter outline-none"
              style={{ background: "transparent", color: "#2D2D2D", fontSize: "16px" }}
            />
          </div>
          {otroNoMultiplo && (
            <p className="font-inter text-xs mt-1.5" style={{ color: "#8A8A7A" }}>
              Sugerencia: los packs suelen calcularse en múltiplos de ${precioRef}.
            </p>
          )}
        </div>
      )}

      <p className="font-inter text-xs text-center leading-relaxed mt-3 mb-4" style={{ color: "#A0A090" }}>
        Tu balance se actualizará cuando confirmemos la recarga.
      </p>

      <button
        onClick={solicitar}
        disabled={!montoValido}
        className="flex items-center justify-center gap-2 w-full rounded-xl py-3.5 font-inter text-sm font-medium spring-press transition-opacity"
        style={{
          minHeight: 44,
          background: montoValido ? VERDE : "rgba(0,0,0,0.06)",
          color: montoValido ? CREAM : "#A0A090",
          cursor: montoValido ? "pointer" : "default",
        }}
      >
        <WhatsAppIcon size={16} />
        Solicitar recarga
      </button>
    </ModalOverlay>
  );
}

/* ══════════════════════════════════════════════
   TU ÚLTIMO LUMO — repetir pedido
   ══════════════════════════════════════════════ */
function UltimoLumoCard({ grupo, onRepetir }: { grupo: PedidoGroup; onRepetir: () => void }) {
  const [hover, setHover] = useState(false);
  const estadoLabels: Record<string, string> = {
    pendiente: "Pendiente",
    confirmado: "Confirmado",
    preparado: "Listo para entrega",
    entregado: "Entregado",
    cancelado: "Cancelado",
  };

  return (
    <section
      className="mx-5 mb-7"
      style={{ animation: "lumoFadeUp 0.6s ease both", animationDelay: "0.42s" }}
    >
      <div
        className="rounded-2xl p-6 md:p-7 flex flex-col md:flex-row md:items-center md:gap-8"
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        style={{
          background: "#fff",
          border: `1px solid ${hover ? `${VERDE}22` : "rgba(74,94,58,0.10)"}`,
          boxShadow: hover ? "0 4px 20px rgba(0,0,0,0.045)" : "0 1px 10px rgba(0,0,0,0.03)",
          transform: hover ? "translateY(-1px)" : "none",
          transition: "border-color 220ms ease-out, box-shadow 220ms ease-out, transform 220ms ease-out",
        }}
      >
        {/* Izquierda: título, apoyo, fórmulas */}
        <div className="flex-1 min-w-0">
          <h2
            className="font-cormorant font-light text-[1.35rem] mb-1.5"
            style={{ color: "#1A1A1A", letterSpacing: "-0.01em" }}
          >
            Tu último LUMO
          </h2>
          <p className="font-inter text-[0.78rem] leading-relaxed mb-4" style={{ color: "#8A8A7A" }}>
            Repite tus fórmulas anteriores y elige una nueva fecha.
          </p>

          <div className="flex flex-wrap gap-2 mb-3">
            {grupo.lineas.map((l, i) => (
              <span
                key={`${l.formulaId}-${i}`}
                className="flex items-center gap-1.5 font-inter text-[0.75rem] px-2.5 py-1 rounded-full"
                style={{ background: `${l.color}0D`, color: "#2D2D2D", border: `1px solid ${l.color}1A` }}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: l.color }} />
                {l.cantidad}x {l.formula}
              </span>
            ))}
          </div>

          <p className="font-inter text-[0.7rem] flex items-center gap-1.5 flex-wrap" style={{ color: "#B5B5A5" }}>
            <CalendarIcon size={11} color="#B5B5A5" />
            {formatDate(grupo.diaEntrega)}
            {estadoLabels[grupo.estado] && (
              <>
                <span style={{ color: "#D8D8C8" }}>·</span>
                <span>{estadoLabels[grupo.estado]}</span>
              </>
            )}
          </p>
        </div>

        {/* Derecha: total y CTA */}
        <div className="mt-5 md:mt-0 md:text-right flex flex-col md:items-end gap-3 md:flex-shrink-0">
          <p className="font-inter text-[0.7rem] hidden md:block" style={{ color: "#A0A090" }}>
            <span className="font-cormorant font-light text-[1.6rem]" style={{ color: "#1A1A1A" }}>
              {grupo.totalBotellas}
            </span>{" "}
            {grupo.totalBotellas === 1 ? "botella" : "botellas"}
          </p>
          <button
            onClick={onRepetir}
            className="w-full md:w-auto rounded-2xl md:rounded-xl py-3.5 md:py-3 md:px-6 font-inter text-sm font-medium spring-press transition-all"
            style={{ background: `${VERDE}0A`, color: VERDE, border: `1px solid ${VERDE}22`, minHeight: 44 }}
          >
            Repetir pedido
          </button>
          <p className="font-inter text-[0.68rem] leading-relaxed md:max-w-[15rem]" style={{ color: "#B5B5A5" }}>
            Usaremos las mismas fórmulas y cantidades. Solo elige una nueva fecha.
          </p>
        </div>
      </div>
    </section>
  );
}

/* ── Footer ── */
function MiLumoFooter() {
  return (
    <footer className="px-5 py-6 text-center" style={{ borderTop: "1px solid rgba(0,0,0,0.04)" }}>
      <span className="font-cormorant text-sm tracking-[0.3em]" style={{ color: "#C0C0B0" }}>L U M O</span>
      <p className="font-inter text-xs mt-1" style={{ color: "#C0C0B0" }}>Prensados en frío · Lotes limitados</p>
    </footer>
  );
}

/* ── Concierge section ── */

const FORMULA_FLAVOR_TAGS: Record<string, string[]> = {
  "verde fresco": ["Ligero", "Fresco", "Herbal"],
  "rojo vital": ["Intenso", "Terroso", "Dulce"],
  "tropical hydrate": ["Frutal", "Brillante", "Hidratante"],
};

function derivePreferences(pedidos: Pedido[], miembro: Miembro) {
  const entregados = pedidos.filter((p) => p.estado === "entregado");
  const totalEntregas = new Set(entregados.map((p) => p.token ?? p.id)).size;
  const totalBotellas = entregados.reduce((s, p) => s + p.cantidad, 0);

  const formulaCounts = new Map<string, { nombre: string; color: string; count: number; id: string }>();
  for (const p of entregados) {
    const key = p.formula_id;
    const existing = formulaCounts.get(key);
    if (existing) existing.count += p.cantidad;
    else formulaCounts.set(key, { nombre: p.formulas?.nombre ?? "—", color: p.formulas?.color_acento ?? VERDE, count: p.cantidad, id: key });
  }
  const sorted = Array.from(formulaCounts.values()).sort((a, b) => b.count - a.count);
  const favorita = sorted[0] ?? null;
  const formulasProbadas = formulaCounts.size;

  const tags: string[] = [];
  const seen = new Set<string>();
  for (const f of sorted) {
    const key = f.nombre.toLowerCase();
    for (const [match, flavorTags] of Object.entries(FORMULA_FLAVOR_TAGS)) {
      if (key.includes(match.split(" ")[0])) {
        for (const t of flavorTags) {
          if (!seen.has(t) && tags.length < 3) { tags.push(t); seen.add(t); }
        }
      }
    }
  }

  const restricciones = miembro.restricciones
    ? miembro.restricciones.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
    : [];

  const notasPreferida = miembro.notas?.match(/Fórmula preferida:\s*(.+?)(?:\s*\||$)/)?.[1]?.trim() ?? null;

  return { totalEntregas, totalBotellas, formulasProbadas, favorita, tags, restricciones, notasPreferida };
}

function getRecommendation(
  prefs: ReturnType<typeof derivePreferences>,
  formulas: FormulaWithIngredients[],
): { formula: FormulaWithIngredients; reason: string } | null {
  formulas = formulas.filter((f) => f.estado === "disponible");
  if (formulas.length === 0) return null;

  if (prefs.notasPreferida) {
    const match = formulas.find((f) => f.nombre.toLowerCase().includes(prefs.notasPreferida!.toLowerCase()));
    if (match) return { formula: match, reason: "Por tu preferencia al registrarte." };
  }

  if (prefs.favorita) {
    const leastTried = formulas
      .filter((f) => f.id !== prefs.favorita!.id)
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
    if (leastTried.length > 0) {
      const tags = prefs.tags;
      const tagDesc = tags.length > 0
        ? `Por tu preferencia por sabores ${tags.slice(0, 2).map((t) => t.toLowerCase()).join(" y ")}.`
        : "Para que descubras algo nuevo.";
      return { formula: leastTried[0], reason: tagDesc };
    }
  }

  return { formula: formulas[0], reason: "Nuestra fórmula ideal para empezar." };
}

/* ── Tu ritmo LUMO: insights de hábito, sin claims de salud ── */
function diaSemanaLabel(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00`);
  const label = d.toLocaleDateString("es-MX", { weekday: "long", timeZone: "America/Mexico_City" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function deriveRitmo(pedidosVisibles: Pedido[], formulas: FormulaWithIngredients[]) {
  // "Disfrutados" es explícitamente lo entregado — nunca cuenta cancelados
  // ni pedidos aún por preparar.
  const entregados = pedidosVisibles.filter((p) => p.estado === "entregado");
  const disfrutados = entregados.reduce((s, p) => s + p.cantidad, 0);

  // Para el resto de las métricas (fórmula, día, ingredientes, mes) usamos
  // todo lo no cancelado: refleja el ritmo real, incluyendo lo agendado.
  const activos = pedidosVisibles.filter((p) => p.estado !== "cancelado");
  const grupos = groupByToken(activos);

  const formulaCounts = new Map<string, { id: string; nombre: string; color: string; count: number }>();
  for (const p of activos) {
    const existing = formulaCounts.get(p.formula_id);
    if (existing) existing.count += p.cantidad;
    else formulaCounts.set(p.formula_id, { id: p.formula_id, nombre: p.formulas?.nombre ?? "—", color: p.formulas?.color_acento ?? VERDE, count: p.cantidad });
  }
  const favoritaBase = Array.from(formulaCounts.values()).sort((a, b) => b.count - a.count)[0] ?? null;
  const favorita = favoritaBase
    ? { ...favoritaBase, descripcion: formulas.find((f) => f.id === favoritaBase.id)?.descripcion ?? null }
    : null;

  const diaCounts = new Map<string, number>();
  for (const g of grupos) {
    const label = diaSemanaLabel(g.diaEntrega);
    diaCounts.set(label, (diaCounts.get(label) ?? 0) + 1);
  }
  const diaLumo = Array.from(diaCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const ingredienteCounts = new Map<string, number>();
  for (const p of activos) {
    const f = formulas.find((fo) => fo.id === p.formula_id);
    for (const ing of f?.ingredientes ?? []) {
      ingredienteCounts.set(ing, (ingredienteCounts.get(ing) ?? 0) + p.cantidad);
    }
  }
  const ingredientes = Array.from(ingredienteCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([nombre]) => nombre);

  const hoyD = new Date();
  const mesActual = hoyD.toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" }).slice(0, 7);
  const esteMes = activos
    .filter((p) => p.dia_entrega.startsWith(mesActual))
    .reduce((s, p) => s + p.cantidad, 0);

  return { disfrutados, favorita, diaLumo, ingredientes, esteMes, totalPedidos: grupos.length };
}

function RitmoLumoCard({ pedidos, formulas, onReservar }: {
  pedidos: Pedido[];
  formulas: FormulaWithIngredients[];
  onReservar: () => void;
}) {
  const [hover, setHover] = useState(false);
  const ritmo = deriveRitmo(pedidos, formulas);

  if (ritmo.totalPedidos === 0) {
    return (
      <div
        className="rounded-2xl p-6 md:p-7 text-center"
        style={{ background: "#fff", boxShadow: "0 1px 6px rgba(0,0,0,0.03)", animation: "lumoFadeUp 0.5s ease both" }}
      >
        <h3 className="font-cormorant font-light text-lg mb-2" style={{ color: "#1A1A1A" }}>
          Tu ritmo LUMO está por comenzar
        </h3>
        <p className="font-inter text-[0.8rem] leading-relaxed mb-5" style={{ color: "#9A9A8A" }}>
          Cuando disfrutes tus primeros pedidos, aquí verás tus fórmulas, días e ingredientes más frecuentes.
        </p>
        <button
          onClick={onReservar}
          className="font-inter text-[0.8rem] font-medium px-5 rounded-xl spring-press transition-all"
          style={{ background: `${VERDE}08`, color: VERDE, border: `1px solid ${VERDE}15`, minHeight: 44 }}
        >
          Reservar mi LUMO
        </button>
      </div>
    );
  }

  const metrics = [
    { label: "LUMO disfrutados", value: `${ritmo.disfrutados}`, sub: ritmo.disfrutados === 1 ? "botella entregada" : "botellas entregadas" },
    ritmo.favorita ? { label: "Tu fórmula más frecuente", value: ritmo.favorita.nombre, sub: ritmo.favorita.descripcion ?? undefined, color: ritmo.favorita.color } : null,
    ritmo.diaLumo ? { label: "Tu día LUMO", value: ritmo.diaLumo, sub: undefined } : null,
    { label: "Este mes", value: `${ritmo.esteMes}`, sub: ritmo.esteMes === 1 ? "mañana con LUMO" : "mañanas con LUMO" },
  ].filter(Boolean) as { label: string; value: string; sub?: string; color?: string }[];

  return (
    <div
      className="rounded-2xl p-6 md:p-7"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        background: "#fff",
        border: `1px solid ${hover ? `${VERDE}22` : "rgba(0,0,0,0.04)"}`,
        boxShadow: hover ? "0 4px 20px rgba(0,0,0,0.045)" : "0 1px 6px rgba(0,0,0,0.03)",
        transform: hover ? "translateY(-1px)" : "none",
        transition: "border-color 220ms ease-out, box-shadow 220ms ease-out, transform 220ms ease-out",
        animation: "lumoFadeUp 0.5s ease both",
      }}
    >
      <h3 className="font-cormorant font-light text-lg mb-1.5" style={{ color: "#1A1A1A" }}>
        Tu ritmo LUMO
      </h3>
      <p className="font-inter text-[0.75rem] leading-relaxed mb-1" style={{ color: "#9A9A8A" }}>
        Una mirada sencilla a cómo LUMO se integra a tu rutina.
      </p>
      {ritmo.totalPedidos === 1 && (
        <p className="font-inter text-[0.72rem] mb-5" style={{ color: "#B5B5A5" }}>
          Tu primer LUMO ya empezó a construir tu ritmo.
        </p>
      )}

      <div className={`grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5 ${ritmo.totalPedidos === 1 ? "mt-1" : "mt-5"}`}>
        {metrics.map((m, i) => (
          <div key={m.label} style={{ animation: "lumoFadeUp 0.4s ease both", animationDelay: `${0.08 * i}s` }}>
            <p className="font-inter text-[0.65rem] tracking-[0.08em] uppercase mb-1.5" style={{ color: "#B5B5A5" }}>
              {m.label}
            </p>
            <p className="font-cormorant font-light text-[1.6rem] leading-tight" style={{ color: m.color ?? "#1A1A1A" }}>
              {m.value}
            </p>
            {m.sub && (
              <p className="font-inter text-[0.72rem] mt-0.5" style={{ color: "#9A9A8A" }}>
                {m.sub}
              </p>
            )}
          </div>
        ))}
      </div>

      <div className="mt-6 pt-5" style={{ borderTop: "1px solid rgba(0,0,0,0.04)" }}>
        <p className="font-inter text-[0.65rem] tracking-[0.08em] uppercase mb-2.5" style={{ color: "#B5B5A5" }}>
          Ingredientes recurrentes
        </p>
        {ritmo.ingredientes.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {ritmo.ingredientes.map((ing, i) => (
              <span
                key={ing}
                className="font-inter text-[0.72rem] px-3 py-1.5 rounded-full"
                style={{
                  background: "rgba(74,94,58,0.05)",
                  color: "#4A5E3A",
                  border: "1px solid rgba(74,94,58,0.1)",
                  animation: "lumoFadeUp 0.4s ease both",
                  animationDelay: `${0.1 + i * 0.06}s`,
                }}
              >
                {ing}
              </span>
            ))}
          </div>
        ) : (
          <p className="font-inter text-[0.75rem] leading-relaxed" style={{ color: "#9A9A8A" }}>
            Conforme sigas pidiendo, aquí aparecerán tus ingredientes más recurrentes.
          </p>
        )}
      </div>
    </div>
  );
}

function ConciergeSection({ miembro, pedidos, formulas, onReservar }: {
  miembro: Miembro;
  pedidos: Pedido[];
  formulas: FormulaWithIngredients[];
  onReservar: (formulaId: string) => void;
}) {
  const prefs = derivePreferences(pedidos, miembro);
  const recommendation = getRecommendation(prefs, formulas);
  const hasData = prefs.totalEntregas > 0;

  return (
    <section className="mx-5 mb-7 flex flex-col gap-4" style={{ animation: "lumoFadeUp 0.5s ease both", animationDelay: "0.6s" }}>
      {/* Tu ritual LUMO */}
      <div className="rounded-2xl p-5" style={{ background: "#fff", boxShadow: "0 1px 6px rgba(0,0,0,0.03)" }}>
        <div className="flex items-center gap-2 mb-3">
          <LeafIcon size={14} color={VERDE} />
          <h3 className="font-cormorant font-light text-base" style={{ color: "#1A1A1A" }}>
            Tu ritual LUMO
          </h3>
        </div>
        {hasData ? (
          <>
            <p className="font-inter text-[0.8rem] leading-relaxed mb-3" style={{ color: "#6B6B5E" }}>
              {prefs.tags.length > 0
                ? `Tus elecciones tienden a sabores ${prefs.tags.slice(0, 2).map((t) => t.toLowerCase()).join(" y ")}.`
                : `Tu fórmula más elegida: ${prefs.favorita?.nombre ?? "—"}.`}
              {prefs.restricciones.length > 0 && " Evitamos ingredientes que marcaste como sensibles para ti."}
            </p>
            {prefs.tags.length > 0 && (
              <div className="flex gap-2 flex-wrap">
                {prefs.tags.map((tag, i) => (
                  <span
                    key={tag}
                    className="font-inter text-[0.65rem] tracking-wide px-3 py-1 rounded-full"
                    style={{
                      background: "rgba(74,94,58,0.06)",
                      color: VERDE,
                      border: "1px solid rgba(74,94,58,0.1)",
                      animation: "lumoFadeUp 0.4s ease both",
                      animationDelay: `${0.7 + i * 0.08}s`,
                    }}
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </>
        ) : (
          <p className="font-inter text-[0.8rem] leading-relaxed" style={{ color: "#9A9A8A" }}>
            Conforme pruebes más fórmulas, LUMO ajustará mejor tus recomendaciones.
          </p>
        )}
      </div>

      {/* Recomendado para ti */}
      {recommendation && (
        <div
          className="rounded-2xl overflow-hidden"
          style={{ background: "#fff", boxShadow: "0 1px 6px rgba(0,0,0,0.03)" }}
        >
          <div className="h-[2px]" style={{ background: `linear-gradient(90deg, ${recommendation.formula.color_acento}30, ${recommendation.formula.color_acento}60, ${recommendation.formula.color_acento}30)` }} />
          <div className="p-5">
            <h3 className="font-cormorant font-light text-base mb-4" style={{ color: "#1A1A1A" }}>
              Recomendado para ti
            </h3>
            <div className="flex items-center gap-3 mb-3">
              <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ background: recommendation.formula.color_acento }} />
              <span className="font-cormorant font-light text-lg" style={{ color: "#1A1A1A" }}>
                {recommendation.formula.nombre}
              </span>
            </div>
            <p className="font-inter text-[0.75rem] mb-4" style={{ color: "#9A9A8A" }}>
              {recommendation.reason}
            </p>
            <button
              onClick={() => onReservar(recommendation.formula.id)}
              className="font-inter text-[0.75rem] font-medium px-5 py-3.5 rounded-xl spring-press transition-all"
              style={{
                background: `${recommendation.formula.color_acento}08`,
                color: recommendation.formula.color_acento,
                border: `1px solid ${recommendation.formula.color_acento}18`,
              }}
            >
              Reservar esta fórmula
            </button>
          </div>
        </div>
      )}

      {/* Tu ritmo LUMO */}
      <RitmoLumoCard pedidos={pedidos} formulas={formulas} onReservar={() => onReservar("")} />
    </section>
  );
}

/* ── Shared empty state for historial sections ── */
function HistorialEmpty({ icon, title, sub }: { icon: React.ReactNode; title: string; sub: string }) {
  return (
    <div className="rounded-2xl p-7 text-center" style={{ background: "#fff", boxShadow: "0 1px 10px rgba(0,0,0,0.03)" }}>
      <div className="w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: "rgba(74,94,58,0.05)" }}>
        {icon}
      </div>
      <p className="font-cormorant font-light text-lg mb-1.5" style={{ color: "#1A1A1A" }}>{title}</p>
      <p className="font-inter text-xs leading-relaxed" style={{ color: "#9A9A8A" }}>{sub}</p>
    </div>
  );
}

/* ── Historial tab ── */
function HistorialTab({ pedidos, movimientos, feedbackTokens, onRepetir }: { pedidos: Pedido[]; movimientos: Movimiento[]; feedbackTokens: Set<string>; onRepetir: (token: string) => void }) {
  const [section, setSection] = useState<"entregas" | "balance">("entregas");
  // Un pedido multifórmula ocupa varias filas del historial pero se repite
  // completo, así que el CTA aparece solo en la primera fila de cada pedido.
  const primeraFilaPorPedido = new Set<string>();
  {
    const vistos = new Set<string>();
    for (const p of pedidos.slice(0, 30)) {
      const key = p.token ?? p.id;
      if (!vistos.has(key)) { vistos.add(key); primeraFilaPorPedido.add(p.id); }
    }
  }

  const hasPedidos = pedidos.length > 0;
  const hasMovimientos = movimientos.length > 0;

  if (!hasPedidos && !hasMovimientos) {
    return (
      <div className="mx-5">
        <HistorialEmpty
          icon={<BottleIcon size={18} color={`${VERDE}80`} />}
          title="Aún no hay actividad."
          sub="Tus entregas y movimientos de balance aparecerán aquí."
        />
      </div>
    );
  }

  const estadoLabel: Record<string, string> = { pendiente: "Pendiente", confirmado: "Confirmado", preparado: "Preparado", entregado: "Entregado", cancelado: "Cancelado" };

  return (
    <section className="mx-5">
      {/* Section toggle */}
      <div className="flex gap-1 rounded-xl p-1 mb-4" style={{ background: "rgba(74,94,58,0.04)" }}>
        <button
          onClick={() => setSection("entregas")}
          className="flex-1 rounded-lg py-3.5 font-inter text-xs font-medium transition-all flex items-center justify-center gap-1.5"
          style={{
            background: section === "entregas" ? "#fff" : "transparent",
            color: section === "entregas" ? "#2D2D2D" : "#8A8A7A",
            boxShadow: section === "entregas" ? "0 1px 3px rgba(0,0,0,0.06)" : "none",
          }}
        >
          <BottleIcon size={12} color={section === "entregas" ? VERDE : "#8A8A7A"} />
          Entregas
        </button>
        <button
          onClick={() => setSection("balance")}
          className="flex-1 rounded-lg py-3.5 font-inter text-xs font-medium transition-all flex items-center justify-center gap-1.5"
          style={{
            background: section === "balance" ? "#fff" : "transparent",
            color: section === "balance" ? "#2D2D2D" : "#8A8A7A",
            boxShadow: section === "balance" ? "0 1px 3px rgba(0,0,0,0.06)" : "none",
          }}
        >
          <DropIcon size={12} color={section === "balance" ? ACCENT : "#8A8A7A"} />
          Balance
        </button>
      </div>

      <div className="flex flex-col gap-2" style={{ animation: "lumoFadeIn 0.25s ease both" }} key={section}>
        {section === "entregas" && (
          pedidos.length === 0 ? (
            <HistorialEmpty
              icon={<BottleIcon size={18} color={`${VERDE}80`} />}
              title="Aún no tienes entregas registradas."
              sub="Cuando recibas tu primer LUMO, aparecerá aquí."
            />
          ) : pedidos.slice(0, 30).map((p) => (
            <div key={p.id} className="rounded-xl overflow-hidden" style={{ background: "#fff" }}>
            <Link href={p.token ? `/mi-pedido/${p.token}` : "#"} className="rounded-xl p-3.5 spring-press block">
              <div className="flex items-center gap-3">
                <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: p.formulas?.color_acento ?? VERDE }} />
                <div className="flex-1 min-w-0">
                  <p className="font-inter text-sm truncate" style={{ color: "#2D2D2D" }}>{p.cantidad}x {nombreLinea(p.formulas?.nombre, p.presentacion_nombre)}</p>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {p.numero_pedido && <span className="font-inter text-xs" style={{ color: "#C0C0B0" }}>#{p.numero_pedido}</span>}
                  <span className="font-inter text-xs" style={{ color: "#8A8A7A" }}>{formatDateShort(p.dia_entrega)}</span>
                </div>
              </div>
              {p.estado === "entregado" && p.token && (
                <div className="flex items-center justify-between mt-2.5 pt-2.5" style={{ borderTop: "1px solid rgba(0,0,0,0.04)" }}>
                  {feedbackTokens.has(p.token) ? (
                    <>
                      <span className="font-inter text-xs flex items-center gap-1" style={{ color: VERDE }}>
                        <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                        Retroalimentación enviada
                      </span>
                      <span className="font-inter text-xs" style={{ color: "#C0C0B0" }}>Gracias</span>
                    </>
                  ) : (
                    <>
                      <span className="font-inter text-xs" style={{ color: "#6DBF67" }}>Entregado</span>
                      <span className="font-inter text-xs flex items-center gap-1" style={{ color: VERDE }}>
                        Cuéntanos tu experiencia
                        <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="9 18 15 12 9 6" /></svg>
                      </span>
                    </>
                  )}
                </div>
              )}
              {p.estado === "cancelado" && (
                <div className="mt-2.5 pt-2.5" style={{ borderTop: "1px solid rgba(0,0,0,0.04)" }}>
                  <p className="font-inter text-xs" style={{ color: ROJO }}>Cancelado</p>
                  <p className="font-inter text-xs mt-1" style={{ color: "#8A8A7A" }}>
                    {textoCancelacion(resumenCancelacion(movimientos, pedidos.filter((x) => (x.token ?? x.id) === (p.token ?? p.id)).map((x) => x.id)))}
                    {p.cancelado_mensaje ? ` · ${p.cancelado_mensaje}` : ""}
                  </p>
                </div>
              )}
            </Link>
            {primeraFilaPorPedido.has(p.id) && (
              <div className="px-3.5 pb-3">
                <button
                  onClick={() => onRepetir(p.token ?? p.id)}
                  className="font-inter text-xs spring-press flex items-center gap-1.5 py-2"
                  style={{ color: "#8A8A7A", minHeight: 44 }}
                >
                  <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                  </svg>
                  Repetir pedido
                </button>
              </div>
            )}
            </div>
          ))
        )}

        {section === "balance" && (
          movimientos.length === 0 ? (
            <HistorialEmpty
              icon={<DropIcon size={18} color={`${ACCENT}80`} />}
              title="Aún no hay movimientos en tu balance."
              sub="Cada recarga y cada reserva quedarán registradas aquí."
            />
          ) : movimientos.slice(0, 30).map((m) => (
            <div key={m.id} className="rounded-xl p-3 flex items-center gap-3" style={{ background: "#fff" }}>
              <div className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0" style={{ background: m.monto > 0 ? "rgba(109,191,103,0.1)" : "rgba(0,0,0,0.04)" }}>
                <span className="font-inter text-xs" style={{ color: m.monto > 0 ? "#6DBF67" : "#8A8A7A" }}>{m.monto > 0 ? "↑" : "↓"}</span>
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-inter text-sm truncate" style={{ color: "#2D2D2D" }}>{m.descripcion}</p>
                {m.mensaje && <p className="font-cormorant italic text-sm break-words" style={{ color: "#8A6D1F" }}>“{m.mensaje}”</p>}
                <p className="font-inter text-xs" style={{ color: "#8A8A7A" }}>{formatDateTime(m.created_at)}</p>
              </div>
              <span className="font-inter text-sm font-medium flex-shrink-0" style={{ color: m.monto > 0 ? "#6DBF67" : "#8A8A7A" }}>
                {m.monto > 0 ? "+" : ""}${Math.abs(m.monto).toLocaleString("es-MX")}
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

/* ── Perfil tab ── */
function PerfilTab({ miembro, pedidos, onLogout }: { miembro: Miembro; pedidos: Pedido[]; onLogout: () => void }) {
  const { config } = useConfig();
  const cambioMsg = encodeURIComponent(`Hola LUMO 🍃 Soy ${miembro.nombre} (${miembro.codigo_miembro}). Me gustaría actualizar mis datos de miembro.`);

  return (
    <section className="mx-5 flex flex-col gap-4">
      <div className="rounded-2xl p-5" style={{ background: "#fff" }}>
        <h3 className="font-cormorant font-semibold text-base mb-3" style={{ color: "#2D2D2D" }}>Mi información</h3>
        <div className="flex flex-col gap-2">
          <InfoRow label="Nombre" value={miembro.nombre} />
          <InfoRow label="Código" value={miembro.codigo_miembro} />
          <InfoRow label="WhatsApp" value={miembro.telefono ?? "—"} />
          {miembro.email && <InfoRow label="Email" value={miembro.email} />}
          {miembro.empresa && <InfoRow label="Empresa" value={miembro.empresa} />}
        </div>
        <a
          href={`https://wa.me/${config.whatsappLumo}?text=${cambioMsg}`}
          target="_blank"
          rel="noopener"
          className="flex items-center justify-center gap-2 w-full mt-4 rounded-xl py-3 font-inter text-sm spring-press"
          style={{ background: "rgba(37,211,102,0.08)", color: "#25D366", border: "1px solid rgba(37,211,102,0.15)" }}
        >
          <WhatsAppIcon size={16} />
          Solicitar cambio de datos
        </a>
      </div>

      {/* Preferencias LUMO */}
      <div className="rounded-2xl p-5" style={{ background: "#fff" }}>
        <h3 className="font-cormorant font-semibold text-base mb-3" style={{ color: "#2D2D2D" }}>Preferencias LUMO</h3>
        <div className="flex flex-col gap-2">
          {miembro.restricciones ? (
            <div className="flex items-start gap-2 rounded-xl p-3" style={{ background: "rgba(224,80,112,0.04)", border: "1px solid rgba(224,80,112,0.08)" }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#E05070" strokeWidth="2" strokeLinecap="round" style={{ marginTop: 1, flexShrink: 0 }}>
                <circle cx="12" cy="12" r="10" /><line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
              </svg>
              <div>
                <span className="font-inter text-[0.7rem]" style={{ color: "#8A8A7A" }}>Ingredientes que prefieres evitar</span>
                <p className="font-inter text-xs font-medium mt-0.5" style={{ color: "#2D2D2D" }}>{miembro.restricciones}</p>
              </div>
            </div>
          ) : (
            <p className="font-inter text-xs" style={{ color: "#9A9A8A" }}>Sin restricciones registradas.</p>
          )}
        </div>
        <p className="font-inter text-[0.65rem] mt-3" style={{ color: "#B5B5A5" }}>
          Usaremos tus preferencias para ajustar recomendaciones futuras.
        </p>
      </div>

      <button
        onClick={onLogout}
        className="w-full rounded-xl py-3 font-inter text-sm transition-all spring-press"
        style={{ background: "rgba(122,32,48,0.06)", color: ROJO, border: "1px solid rgba(122,32,48,0.12)" }}
      >
        Cerrar sesión
      </button>
    </section>
  );
}

/* ── Shared ── */
function ModalOverlay({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.4)", backdropFilter: "blur(4px)", animation: "lumoFadeIn 0.3s ease both" }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl p-6 max-h-[85vh] overflow-y-auto"
        style={{ background: CREAM, boxShadow: "0 8px 40px rgba(0,0,0,0.12)", animation: "lumoSlideUp 0.4s var(--spring) both" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-end mb-2">
          <button onClick={onClose} className="p-1 spring-press" style={{ color: "#8A8A7A" }}>
            <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

type PedidoGroup = {
  token: string;
  numeroPedido: number | null;
  estado: string;
  diaEntrega: string;
  lineas: { cantidad: number; formulaId: string; presentacionId: string | null; formula: string; color: string }[];
  totalBotellas: number;
};

function groupByToken(pedidos: Pedido[]): PedidoGroup[] {
  const map = new Map<string, PedidoGroup>();
  for (const p of pedidos) {
    const key = p.token ?? p.id;
    const existing = map.get(key);
    if (existing) {
      existing.lineas.push({ cantidad: p.cantidad, formulaId: p.formula_id, presentacionId: p.presentacion_id, formula: nombreLinea(p.formulas?.nombre, p.presentacion_nombre), color: p.formulas?.color_acento ?? VERDE });
      existing.totalBotellas += p.cantidad;
      if (p.numero_pedido && !existing.numeroPedido) existing.numeroPedido = p.numero_pedido;
    } else {
      map.set(key, {
        token: p.token ?? p.id,
        numeroPedido: p.numero_pedido,
        estado: p.estado,
        diaEntrega: p.dia_entrega,
        lineas: [{ cantidad: p.cantidad, formulaId: p.formula_id, presentacionId: p.presentacion_id, formula: nombreLinea(p.formulas?.nombre, p.presentacion_nombre), color: p.formulas?.color_acento ?? VERDE }],
        totalBotellas: p.cantidad,
      });
    }
  }
  return Array.from(map.values());
}

function PedidoGroupCard({ group }: { group: PedidoGroup }) {
  const estadoColors: Record<string, string> = { pendiente: TROPICAL, confirmado: VERDE, preparado: "#6DBF67", entregado: "#6DBF67", cancelado: ROJO };
  const estadoLabels: Record<string, string> = { pendiente: "Pendiente", confirmado: "Confirmado", preparado: "Listo para entrega", entregado: "Entregado", cancelado: "Cancelado" };
  const isActive = group.estado === "pendiente" || group.estado === "confirmado" || group.estado === "preparado";
  const statusColor = estadoColors[group.estado] ?? "#888";

  return (
    <Link href={`/mi-pedido/${group.token}`} className="block rounded-2xl p-4 spring-press" style={{ background: "#fff", boxShadow: "0 1px 6px rgba(0,0,0,0.04)" }}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          {isActive && (
            <div className="relative w-2.5 h-2.5">
              <div className="absolute inset-0 rounded-full" style={{ background: statusColor, animation: "accentPulse 2s ease infinite" }} />
              <div className="absolute inset-0 rounded-full" style={{ background: statusColor }} />
            </div>
          )}
          <span className="font-inter text-xs font-medium" style={{ color: statusColor }}>{estadoLabels[group.estado] ?? group.estado}</span>
        </div>
        {group.numeroPedido && (
          <span className="font-inter text-xs px-2 py-0.5 rounded-full" style={{ background: "rgba(0,0,0,0.04)", color: "#8A8A7A" }}>#{group.numeroPedido}</span>
        )}
      </div>
      {group.lineas.map((l, i) => (
        <div key={i} className="flex items-center gap-2 mb-1">
          <div className="w-2.5 h-2.5 rounded-full" style={{ background: l.color }} />
          <span className="font-inter text-sm" style={{ color: "#2D2D2D" }}>{l.cantidad}x {l.formula}</span>
        </div>
      ))}
      <div className="flex items-center justify-between mt-3 pt-3" style={{ borderTop: "1px solid rgba(0,0,0,0.04)" }}>
        <p className="font-inter text-xs" style={{ color: "#8A8A7A" }}>Entrega: {formatDate(group.diaEntrega)}</p>
        <span className="font-inter text-xs flex items-center gap-1" style={{ color: VERDE }}>
          Ver status <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="9 18 15 12 9 6" /></svg>
        </span>
      </div>
    </Link>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between py-1.5" style={{ borderBottom: "1px solid rgba(0,0,0,0.04)" }}>
      <span className="font-inter text-xs" style={{ color: "#8A8A7A" }}>{label}</span>
      <span className="font-inter text-sm" style={{ color: "#2D2D2D" }}>{value}</span>
    </div>
  );
}

/* ── Helpers ── */
function greeting(): string {
  const h = parseInt(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/Mexico_City" }), 10);
  if (h < 12) return "Buenos días";
  if (h < 19) return "Buenas tardes";
  return "Buenas noches";
}

function formatDate(dateStr: string): string {
  const label = new Date(dateStr + "T12:00:00").toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatDateShort(dateStr: string): string {
  return new Date(dateStr + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short" });
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
}

function getNextDeliveryDays(diasActivos?: number[]): { value: string; dayLabel: string; fullLabel: string; disponible: boolean }[] {
  const days: { value: string; dayLabel: string; fullLabel: string; disponible: boolean }[] = [];
  const now = new Date();
  for (let i = 1; i <= 14 && days.length < 6; i++) {
    const d = new Date(now);
    d.setDate(now.getDate() + i);
    const dow = d.getDay();
    if (dow === 0) continue;
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const dayName = d.toLocaleDateString("es-MX", { weekday: "long" });
    const dayLabel = dayName.charAt(0).toUpperCase() + dayName.slice(1) + " " + d.getDate();
    const fullLabel = d.toLocaleDateString("es-MX", { day: "numeric", month: "long" });
    const disponible = !diasActivos || diasActivos.length === 0 || diasActivos.includes(dow);
    days.push({ value: iso, dayLabel, fullLabel, disponible });
  }
  return days;
}

/* ── Icons ── */
function DropIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color} stroke="none">
      <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
    </svg>
  );
}

function BottleIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 2h4v3l2 3v12a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V8l2-3V2z" />
      <path d="M10 2h4" />
      <path d="M8 8h8" />
    </svg>
  );
}

function LeafIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round">
      <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10z" />
      <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
    </svg>
  );
}

function CalendarIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" style={{ display: "inline", verticalAlign: "middle", marginRight: 4 }}>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}

function ClockIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" style={{ display: "inline", verticalAlign: "middle" }}>
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}

function CheckIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function WhatsAppIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="#25D366">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  );
}

function LeafIllustration() {
  return (
    <div className="mb-3">
      <svg width={40} height={40} viewBox="0 0 24 24" fill="none" stroke="#C0C0B0" strokeWidth="1.2" strokeLinecap="round" className="mx-auto opacity-40">
        <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10z" />
        <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
      </svg>
    </div>
  );
}
