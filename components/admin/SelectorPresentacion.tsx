"use client";

import { useEffect, useState } from "react";
import { adminDb } from "@/lib/admin-db";
import { ordenarPresentaciones, type Presentacion } from "@/lib/catalogo";

/** Tamaño de un producto en los pedidos del admin. Solo aparece si hay más de uno. */
export default function SelectorPresentacion({ formulaId, value, onChange }: {
  formulaId: string;
  value: string;
  onChange: (id: string) => void;
}) {
  const [lista, setLista] = useState<Presentacion[]>([]);

  useEffect(() => {
    let vigente = true;
    setLista([]);
    onChange("");
    adminDb.from("presentaciones").select("*").eq("formula_id", formulaId).eq("activa", true)
      .then(({ data }) => {
        if (!vigente) return;
        const ordenadas = ((data ?? []) as Presentacion[]).sort(ordenarPresentaciones);
        setLista(ordenadas);
        onChange(ordenadas[0]?.id ?? "");
      });
    return () => { vigente = false; };
    // onChange cambia en cada render del formulario; solo importa el producto.
  }, [formulaId]);

  if (lista.length < 2) return null;
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Tamaño"
      className="w-full rounded-xl px-4 py-2.5 font-inter text-sm outline-none"
      style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F0E8" }}>
      {lista.map((x) => <option key={x.id} value={x.id} style={{ background: "#1a1a1a" }}>{x.nombre} · ${x.precio}</option>)}
    </select>
  );
}
