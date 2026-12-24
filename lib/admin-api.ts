export async function adminWrite(
  table: string,
  operation: "insert" | "update" | "delete" | "upsert",
  payload: Record<string, unknown> | Record<string, unknown>[],
  filters?: { column: string; value: unknown }[],
  options?: { onConflict?: string; select?: boolean },
): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  const res = await fetch("/api/admin/db", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ table, operation, payload, filters, options }),
  });
  const out = await res.json().catch(() => ({ ok: false, error: "Sin respuesta del servidor" }));
  // Pedidos y saldo mueven dinero: un fallo (p. ej. saldo insuficiente) se avisa siempre.
  if (!out.ok && (table === "pedidos" || table === "movimientos_balance") && typeof window !== "undefined") {
    window.alert(out.error ?? "No se pudo guardar");
  }
  return out;
}
