/**
 * Next 14 guarda en su Data Cache los `fetch` que hace supabase-js en el
 * servidor, incluso en rutas `force-dynamic`: saldos y estados de pedido
 * salían viejos y el keepalive no llegaba a la base. Todo cliente de Supabase
 * debe usar este fetch.
 */
export const noStoreFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, cache: "no-store" });
