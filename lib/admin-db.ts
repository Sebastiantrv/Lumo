import { PostgrestClient } from "@supabase/postgrest-js";

/**
 * Lecturas del panel admin. Misma sintaxis que `supabase.from(...)`, pero las
 * peticiones pasan por /api/admin/rest, que exige sesión de administrador.
 * Es de solo lectura: las escrituras siguen en `adminWrite`.
 */
const origin = typeof window === "undefined" ? "http://localhost" : window.location.origin;

export const adminDb = new PostgrestClient(`${origin}/api/admin/rest`, {
  fetch: async (input, init) => {
    const res = await fetch(input, { ...init, redirect: "manual", cache: "no-store" });
    // Sesión vencida: el middleware redirige a /login en vez de responder JSON.
    if (res.type === "opaqueredirect" || res.status === 401) {
      window.location.href = "/login";
      return new Response(JSON.stringify({ message: "Sesión expirada" }), { status: 401 });
    }
    return res;
  },
});
