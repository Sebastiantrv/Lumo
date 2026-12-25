type Mov = { monto: number | string; descripcion: string; referencia_pedido: string | null };

export type ResumenCancelacion = { devuelto: number; retenido: number };

/** Qué pasó con el saldo de unos pedidos cancelados, según el historial. */
export function resumenCancelacion(movimientos: Mov[], ids: string[]): ResumenCancelacion {
  const suyos = movimientos.filter((m) => m.referencia_pedido && ids.includes(m.referencia_pedido));
  const neto = suyos.reduce((s, m) => s + Number(m.monto), 0);
  const devuelto = suyos
    .filter((m) => Number(m.monto) > 0 && m.descripcion.startsWith("Balance LUMO por pedido cancelado"))
    .reduce((s, m) => s + Number(m.monto), 0);
  return { devuelto: neto < 0 ? 0 : devuelto, retenido: Math.max(0, -neto) };
}

export function textoCancelacion({ devuelto, retenido }: ResumenCancelacion): string {
  if (retenido > 0) return `Como ya estaba preparado, esta vez los $${retenido} no regresaron a tu saldo.`;
  if (devuelto > 0) return `$${devuelto} regresaron a tu saldo.`;
  return "Tu saldo no cambió.";
}
