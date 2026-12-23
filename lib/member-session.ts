/** Sesión de Mi LUMO en el navegador: solo se guarda el token firmado. */
export const SESSION_KEY = "lumo_session";

export function memberFetch(input: string, init: RequestInit = {}): Promise<Response> {
  let token = "";
  try {
    token = JSON.parse(localStorage.getItem(SESSION_KEY) ?? "{}").token ?? "";
  } catch {
    // Sesión corrupta: se manda sin token y el servidor responde 401.
  }
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(input, { ...init, headers, cache: "no-store" });
}
