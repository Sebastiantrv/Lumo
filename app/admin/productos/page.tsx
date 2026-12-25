"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { adminDb as db } from "@/lib/admin-db";
import { adminWrite } from "@/lib/admin-api";
import { ordenarPresentaciones, type EstadoProducto, type Presentacion, type Producto } from "@/lib/catalogo";

type Ingrediente = { id: string; nombre: string; unidad: string };
type Linea = { id: string; formula_id: string; ingrediente_id: string; gramos: number };
type Fila = Omit<Producto, "ingredientes" | "presentaciones">;

const ESTADOS: { id: EstadoProducto; label: string; ayuda: string; color: string }[] = [
  { id: "disponible", label: "Disponible", ayuda: "Se muestra y se puede pedir", color: "#6DBF67" },
  { id: "agotado", label: "Agotado", ayuda: "Se muestra, no se puede pedir", color: "#E6A800" },
  { id: "oculto", label: "Oculto", ayuda: "No se muestra", color: "#8A8A8A" },
];

const campo = "w-full rounded-xl px-3 py-2.5 font-inter text-sm outline-none";
const campoStyle: React.CSSProperties = { background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F0E8" };
const tarjeta: React.CSSProperties = { background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)" };
const botonClaro: React.CSSProperties = { background: "#F5F0E8", color: "#0D0D0D" };
const botonSuave: React.CSSProperties = { background: "rgba(255,255,255,0.06)", color: "#F5F0E8", border: "1px solid rgba(255,255,255,0.1)" };

/** Escribe y avisa si algo falla. Devuelve null cuando no se guardó. */
async function guardar(
  table: string,
  operation: "insert" | "update" | "delete",
  payload: Record<string, unknown>,
  id?: string,
  traduccion?: string,
) {
  const res = await adminWrite(table, operation, payload, id ? [{ column: "id", value: id }] : undefined,
    operation === "insert" ? { select: true } : undefined);
  if (res.ok) return res;
  const error = res.error ?? "No se pudo guardar";
  if (/duplicate key/i.test(error)) alert("Ya existe uno con ese nombre.");
  else alert(/foreign key/i.test(error) && traduccion ? traduccion : error);
  return null;
}

/** Reduce la foto en el navegador antes de subirla. */
async function prepararFoto(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const escala = Math.min(1, 1200 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * escala);
  canvas.height = Math.round(img.height * escala);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const exportar = (tipo: string) => new Promise<Blob>((ok, mal) =>
    canvas.toBlob((b) => (b ? ok(b) : mal(new Error("No se pudo leer la foto"))), tipo, 0.85));
  const webp = await exportar("image/webp");
  if (webp.type === "image/webp") return webp;
  // Safari antiguo no genera WebP.
  const png = await exportar("image/png");
  return png.size < 3.5 * 1024 * 1024 ? png : exportar("image/jpeg");
}

function slugDe(nombre: string) {
  const base = nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `${base || "producto"}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function ProductosPage() {
  const [productos, setProductos] = useState<Fila[]>([]);
  const [presentaciones, setPresentaciones] = useState<Presentacion[]>([]);
  const [ingredientes, setIngredientes] = useState<Ingrediente[]>([]);
  const [receta, setReceta] = useState<Linea[]>([]);
  const [cupoDia, setCupoDia] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    const [f, p, i, r, c] = await Promise.all([
      db.from("formulas").select("*").order("orden").order("nombre"),
      db.from("presentaciones").select("*"),
      db.from("ingredientes").select("*").order("nombre"),
      db.from("recetas").select("id, formula_id, ingrediente_id, gramos"),
      db.from("configuracion").select("valor").eq("clave", "capacidad_diaria"),
    ]);
    setError((f.error ?? p.error ?? i.error ?? r.error)?.message ?? "");
    setProductos((f.data ?? []) as Fila[]);
    setPresentaciones(((p.data ?? []) as Presentacion[]).sort(ordenarPresentaciones));
    setIngredientes((i.data ?? []) as Ingrediente[]);
    setReceta((r.data ?? []) as Linea[]);
    setCupoDia((c.data?.[0] as { valor: string } | undefined)?.valor ?? null);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <div className="w-5 h-5 rounded-full border-2 animate-spin" style={{ borderColor: "#4A5E3A", borderTopColor: "transparent" }} />
      </div>
    );
  }

  return (
    <div className="max-w-2xl">
      <div className="flex items-end justify-between gap-4 mb-2">
        <div>
          <p className="font-inter text-xs uppercase tracking-widest mb-1" style={{ color: "#4A5E3A" }}>Catálogo</p>
          <h1 className="font-cormorant font-light text-[#F5F0E8]" style={{ fontSize: "2rem" }}>Productos</h1>
        </div>
        <button onClick={() => setNuevo(true)} className="rounded-xl px-4 py-2.5 font-inter text-sm font-medium" style={botonClaro}>+ Nuevo producto</button>
      </div>
      <p className="font-inter text-sm mb-6" style={{ color: "#8A8A8A" }}>
        Cupo del día: <strong style={{ color: "#F5F0E8" }}>{cupoDia ? `${cupoDia} lugares` : "sin límite"}</strong>.{" "}
        <Link href="/admin/configuracion" style={{ color: "#6DBF67" }}>Cambiar</Link>
      </p>

      {error && <p className="font-inter text-sm mb-4" style={{ color: "#E05070" }}>No se pudo leer el catálogo: {error}</p>}

      {nuevo && <NuevoProducto onCancel={() => setNuevo(false)} onCreado={async (id) => { setNuevo(false); await load(); setAbierto(id); }} />}

      <div className="flex flex-col gap-3">
        {productos.map((p) => {
          const suyas = presentaciones.filter((x) => x.formula_id === p.id);
          const estaAbierto = abierto === p.id;
          return (
            <div key={p.id} className="rounded-2xl overflow-hidden" style={{ ...tarjeta, borderColor: `${p.color_acento}40` }}>
              <div className="p-4 flex items-center gap-3">
                <Miniatura url={p.imagen_url} color={p.color_acento} />
                <div className="flex-1 min-w-0">
                  <p className="font-inter text-sm font-semibold truncate" style={{ color: "#F5F0E8" }}>{p.nombre}</p>
                  <p className="font-inter text-xs truncate" style={{ color: "#8A8A8A" }}>
                    {suyas.filter((x) => x.activa).map((x) => `${x.nombre} $${x.precio}`).join(" · ") || "Sin presentaciones activas: no se muestra"}
                  </p>
                </div>
                <button onClick={() => setAbierto(estaAbierto ? null : p.id)} className="rounded-lg px-3 py-2 font-inter text-xs" style={botonSuave}>
                  {estaAbierto ? "Cerrar" : "Editar"}
                </button>
              </div>

              <div className="px-4 pb-4 grid grid-cols-3 gap-2">
                {ESTADOS.map((e) => (
                  <button key={e.id} title={e.ayuda}
                    onClick={async () => { if (p.estado !== e.id && await guardar("formulas", "update", { estado: e.id }, p.id)) load(); }}
                    className="rounded-lg py-1.5 font-inter text-xs"
                    style={p.estado === e.id
                      ? { background: `${e.color}22`, color: e.color, border: `1px solid ${e.color}66` }
                      : { background: "transparent", color: "#666", border: "1px solid rgba(255,255,255,0.08)" }}>
                    {e.label}
                  </button>
                ))}
              </div>

              {estaAbierto && (
                <div className="px-4 pb-5 flex flex-col gap-6" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                  <Datos producto={p} onSaved={load} />
                  <Presentaciones productoId={p.id} lista={suyas} onSaved={load} />
                  <Receta productoId={p.id} lineas={receta.filter((r) => r.formula_id === p.id)} ingredientes={ingredientes} onSaved={load} />
                  <button
                    onClick={async () => {
                      if (!confirm(`¿Eliminar ${p.nombre}? Se borran sus presentaciones y receta.`)) return;
                      if (await guardar("formulas", "delete", {}, p.id, "Este producto ya tiene pedidos. Márcalo como Oculto para conservar el historial.")) load();
                    }}
                    className="self-start font-inter text-xs" style={{ color: "#E05070" }}>
                    Eliminar producto
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <ListaIngredientes ingredientes={ingredientes} onSaved={load} />
    </div>
  );
}

function Miniatura({ url, color }: { url: string | null; color: string }) {
  return (
    <div className="w-12 h-14 rounded-xl flex items-center justify-center shrink-0 overflow-hidden" style={{ background: `${color}18` }}>
      {url
        ? <img src={url} alt="" className="w-full h-full object-contain" />
        : <span className="w-3 h-3 rounded-full" style={{ background: color }} />}
    </div>
  );
}

function Etiqueta({ texto, children }: { texto: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 min-w-0">
      <span className="font-inter text-[0.65rem] uppercase tracking-widest" style={{ color: "#8A8A8A" }}>{texto}</span>
      {children}
    </label>
  );
}

function Titulo({ children, ayuda }: { children: React.ReactNode; ayuda?: string }) {
  return (
    <div className="pt-4">
      <h3 className="font-inter text-xs uppercase tracking-widest" style={{ color: "#F5F0E8" }}>{children}</h3>
      {ayuda && <p className="font-inter text-xs mt-1" style={{ color: "#666" }}>{ayuda}</p>}
    </div>
  );
}

function NuevoProducto({ onCancel, onCreado }: { onCancel: () => void; onCreado: (id: string) => void }) {
  const [nombre, setNombre] = useState("");
  const [precio, setPrecio] = useState("");
  const [tamano, setTamano] = useState("Botella 350 ml");
  const [color, setColor] = useState("#4A5E3A");
  const [saving, setSaving] = useState(false);

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    // Nace oculto para que lo completes antes de que alguien lo vea.
    const res = await guardar("formulas", "insert", { nombre: nombre.trim(), slug: slugDe(nombre), color_acento: color, precio: Number(precio), estado: "oculto", orden: 100 });
    const id = (res?.data as { id?: string } | undefined)?.id;
    if (!id) { setSaving(false); return; }
    await guardar("presentaciones", "insert", { formula_id: id, nombre: tamano.trim(), precio: Number(precio) });
    onCreado(id);
  }

  return (
    <form onSubmit={crear} className="rounded-2xl p-4 mb-4 grid grid-cols-2 gap-3" style={tarjeta}>
      <Etiqueta texto="Nombre"><input required value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Shot de jengibre" className={campo} style={campoStyle} /></Etiqueta>
      <Etiqueta texto="Primer tamaño"><input required value={tamano} onChange={(e) => setTamano(e.target.value)} className={campo} style={campoStyle} /></Etiqueta>
      <Etiqueta texto="Precio"><input required type="number" min="0" step="any" value={precio} onChange={(e) => setPrecio(e.target.value)} className={campo} style={campoStyle} /></Etiqueta>
      <Etiqueta texto="Color"><input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="w-full h-[42px] rounded-xl" style={campoStyle} /></Etiqueta>
      <button type="submit" disabled={saving} className="rounded-xl py-2.5 font-inter text-sm font-medium" style={botonClaro}>{saving ? "Creando..." : "Crear"}</button>
      <button type="button" onClick={onCancel} className="rounded-xl py-2.5 font-inter text-sm" style={botonSuave}>Cancelar</button>
    </form>
  );
}

function Datos({ producto, onSaved }: { producto: Fila; onSaved: () => void }) {
  const [f, setF] = useState({
    nombre: producto.nombre,
    subtitulo: producto.subtitulo ?? "",
    descripcion: producto.descripcion ?? "",
    color_acento: producto.color_acento,
    cupo_diario: producto.cupo_diario?.toString() ?? "",
    orden: String(producto.orden),
  });
  const [subiendo, setSubiendo] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => { setF({ ...f, [k]: e.target.value }); setGuardado(false); };

  async function subirFoto(file: File) {
    setSubiendo(true);
    try {
      const form = new FormData();
      form.append("file", await prepararFoto(file));
      const out = await (await fetch("/api/admin/upload", { method: "POST", body: form })).json();
      if (!out.ok) alert(out.error ?? "No se pudo subir la foto");
      else if (await guardar("formulas", "update", { imagen_url: out.url }, producto.id)) onSaved();
    } catch {
      alert("No se pudo leer la foto. Prueba con un JPG o PNG.");
    }
    setSubiendo(false);
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const ok = await guardar("formulas", "update", {
      nombre: f.nombre.trim(),
      subtitulo: f.subtitulo.trim() || null,
      descripcion: f.descripcion.trim() || null,
      color_acento: f.color_acento,
      cupo_diario: f.cupo_diario ? Number(f.cupo_diario) : null,
      orden: parseInt(f.orden, 10) || 0,
    }, producto.id);
    if (ok) { setGuardado(true); onSaved(); }
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-3">
      <Titulo>Datos y foto</Titulo>
      <div className="flex items-center gap-3">
        <Miniatura url={producto.imagen_url} color={producto.color_acento} />
        <label className="rounded-lg px-3 py-2 font-inter text-xs cursor-pointer" style={botonSuave}>
          {subiendo ? "Subiendo..." : producto.imagen_url ? "Cambiar foto" : "Subir foto"}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/heic" className="hidden" disabled={subiendo}
            onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) subirFoto(file); }} />
        </label>
        {producto.imagen_url && (
          <button type="button" className="font-inter text-xs" style={{ color: "#666" }}
            onClick={async () => { if (confirm("¿Quitar la foto?") && await guardar("formulas", "update", { imagen_url: null }, producto.id)) onSaved(); }}>
            Quitar
          </button>
        )}
      </div>
      <Etiqueta texto="Nombre"><input required value={f.nombre} onChange={set("nombre")} className={campo} style={campoStyle} /></Etiqueta>
      <Etiqueta texto="Frase corta (sitio)"><input value={f.subtitulo} onChange={set("subtitulo")} maxLength={80} className={campo} style={campoStyle} /></Etiqueta>
      <Etiqueta texto="Descripción (Mi LUMO)"><input value={f.descripcion} onChange={set("descripcion")} maxLength={140} className={campo} style={campoStyle} /></Etiqueta>
      <div className="grid grid-cols-3 gap-3">
        <Etiqueta texto="Color"><input type="color" value={f.color_acento} onChange={set("color_acento")} className="w-full h-[42px] rounded-xl" style={campoStyle} /></Etiqueta>
        <Etiqueta texto="Tope por día"><input type="number" min="0.1" step="any" value={f.cupo_diario} onChange={set("cupo_diario")} placeholder="Sin tope" className={campo} style={campoStyle} /></Etiqueta>
        <Etiqueta texto="Orden"><input type="number" value={f.orden} onChange={set("orden")} className={campo} style={campoStyle} /></Etiqueta>
      </div>
      <button type="submit" className="self-start rounded-xl px-4 py-2 font-inter text-xs font-medium" style={botonClaro}>{guardado ? "Guardado ✓" : "Guardar datos"}</button>
    </form>
  );
}

function Presentaciones({ productoId, lista, onSaved }: { productoId: string; lista: Presentacion[]; onSaved: () => void }) {
  return (
    <div className="flex flex-col gap-3">
      <Titulo ayuda="Cupo: lugares del día que ocupa cada pieza. Receta: 1 = completa, 0.5 = la mitad.">Tamaños y precios</Titulo>
      {lista.map((x) => <FilaPresentacion key={x.id} productoId={productoId} actual={x} onSaved={onSaved} />)}
      <details>
        <summary className="font-inter text-xs cursor-pointer" style={{ color: "#6DBF67" }}>+ Agregar tamaño</summary>
        <div className="mt-3"><FilaPresentacion productoId={productoId} onSaved={onSaved} /></div>
      </details>
    </div>
  );
}

function FilaPresentacion({ productoId, actual, onSaved }: { productoId: string; actual?: Presentacion; onSaved: () => void }) {
  const vacio = { nombre: "", ml: "", precio: "", cupo: "1", factor_receta: "1", activa: true };
  const desde = (x?: Presentacion) => x
    ? { nombre: x.nombre, ml: x.ml?.toString() ?? "", precio: String(x.precio), cupo: String(x.cupo), factor_receta: String(x.factor_receta), activa: x.activa }
    : vacio;
  const [f, setF] = useState(desde(actual));
  const cambiado = JSON.stringify(f) !== JSON.stringify(desde(actual));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      nombre: f.nombre.trim(),
      ml: f.ml ? parseInt(f.ml, 10) : null,
      precio: Number(f.precio),
      cupo: Number(f.cupo),
      factor_receta: Number(f.factor_receta),
      activa: f.activa,
    };
    const ok = actual
      ? await guardar("presentaciones", "update", payload, actual.id)
      : await guardar("presentaciones", "insert", { ...payload, formula_id: productoId, orden: 10 });
    if (ok) { if (!actual) setF(vacio); onSaved(); }
  }

  const num = (k: "ml" | "precio" | "cupo" | "factor_receta", texto: string, requerido = true) => (
    <Etiqueta texto={texto}>
      <input type="number" step="any" min={k === "precio" ? "0" : "0.01"} required={requerido} value={f[k]} onChange={set(k)} className={campo} style={campoStyle} />
    </Etiqueta>
  );

  return (
    <form onSubmit={enviar} className="rounded-xl p-3 flex flex-col gap-2" style={tarjeta}>
      <Etiqueta texto="Nombre del tamaño"><input required value={f.nombre} onChange={set("nombre")} placeholder="Ej. Shot 60 ml" className={campo} style={campoStyle} /></Etiqueta>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {num("precio", "Precio $")}
        {num("cupo", "Cupo")}
        {num("factor_receta", "Receta ×")}
        {num("ml", "ml", false)}
      </div>
      <div className="flex items-center gap-3 flex-wrap">
        <label className="flex items-center gap-2 font-inter text-xs" style={{ color: "#8A8A8A" }}>
          <input type="checkbox" checked={f.activa} onChange={(e) => setF({ ...f, activa: e.target.checked })} />
          A la venta
        </label>
        {(cambiado || !actual) && <button type="submit" className="rounded-lg px-3 py-1.5 font-inter text-xs font-medium" style={botonClaro}>{actual ? "Guardar" : "Agregar"}</button>}
        {actual && (
          <button type="button" className="ml-auto font-inter text-xs" style={{ color: "#E05070" }}
            onClick={async () => {
              if (!confirm(`¿Eliminar "${actual.nombre}"?`)) return;
              if (await guardar("presentaciones", "delete", {}, actual.id, "Este tamaño ya tiene pedidos. Desmarca \"A la venta\" para retirarlo.")) onSaved();
            }}>
            Eliminar
          </button>
        )}
      </div>
    </form>
  );
}

function Receta({ productoId, lineas, ingredientes, onSaved }: { productoId: string; lineas: Linea[]; ingredientes: Ingrediente[]; onSaved: () => void }) {
  const [elegido, setElegido] = useState("");
  const [nombre, setNombre] = useState("");
  const [unidad, setUnidad] = useState("g");
  const [cantidad, setCantidad] = useState("");
  const usados = new Set(lineas.map((l) => l.ingrediente_id));
  const libres = ingredientes.filter((i) => !usados.has(i.id));
  const ordenadas = [...lineas].sort((a, b) => b.gramos - a.gramos);

  async function agregar(e: React.FormEvent) {
    e.preventDefault();
    let id = elegido;
    if (id === "nuevo") {
      const res = await guardar("ingredientes", "insert", { nombre: nombre.trim(), unidad });
      id = (res?.data as { id?: string } | undefined)?.id ?? "";
    }
    if (!id) return;
    if (await guardar("recetas", "insert", { formula_id: productoId, ingrediente_id: id, gramos: Number(cantidad) })) {
      setElegido(""); setNombre(""); setCantidad(""); onSaved();
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Titulo ayuda="Cantidades para una receta completa (×1). Alimentan la lista de compras.">Receta</Titulo>
      {ordenadas.map((l) => {
        const ing = ingredientes.find((i) => i.id === l.ingrediente_id);
        return (
          <div key={l.id} className="flex items-center gap-2">
            <span className="flex-1 font-inter text-sm" style={{ color: "#F5F0E8" }}>{ing?.nombre}</span>
            <input type="number" step="any" min="0.01" defaultValue={l.gramos} aria-label={`Cantidad de ${ing?.nombre}`}
              onBlur={async (e) => {
                const v = Number(e.target.value);
                if (v > 0 && v !== l.gramos && await guardar("recetas", "update", { gramos: v, updated_at: new Date().toISOString() }, l.id)) onSaved();
              }}
              className="w-20 rounded-lg px-2 py-1.5 font-inter text-sm text-right outline-none" style={campoStyle} />
            <span className="w-8 font-inter text-xs" style={{ color: "#666" }}>{ing?.unidad}</span>
            <button type="button" aria-label={`Quitar ${ing?.nombre}`} className="font-inter text-sm px-2" style={{ color: "#E05070" }}
              onClick={async () => { if (confirm(`¿Quitar ${ing?.nombre} de la receta?`) && await guardar("recetas", "delete", {}, l.id)) onSaved(); }}>✕</button>
          </div>
        );
      })}

      <form onSubmit={agregar} className="flex gap-2 flex-wrap pt-2">
        <select required value={elegido} onChange={(e) => setElegido(e.target.value)} className="flex-1 min-w-[10rem] rounded-xl px-3 py-2 font-inter text-sm" style={campoStyle} aria-label="Ingrediente">
          <option value="" style={{ background: "#1a1a1a" }}>+ Agregar ingrediente…</option>
          {libres.map((i) => <option key={i.id} value={i.id} style={{ background: "#1a1a1a" }}>{i.nombre}</option>)}
          <option value="nuevo" style={{ background: "#1a1a1a" }}>Crear uno nuevo</option>
        </select>
        {elegido === "nuevo" && (
          <>
            <input required value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre" className="flex-1 min-w-[8rem] rounded-xl px-3 py-2 font-inter text-sm outline-none" style={campoStyle} />
            <select value={unidad} onChange={(e) => setUnidad(e.target.value)} className="rounded-xl px-2 py-2 font-inter text-sm" style={campoStyle} aria-label="Unidad">
              {["g", "ml", "pza"].map((u) => <option key={u} style={{ background: "#1a1a1a" }}>{u}</option>)}
            </select>
          </>
        )}
        {elegido && (
          <>
            <input required type="number" step="any" min="0.01" value={cantidad} onChange={(e) => setCantidad(e.target.value)} placeholder="Cantidad" className="w-24 rounded-xl px-3 py-2 font-inter text-sm outline-none" style={campoStyle} />
            <button type="submit" className="rounded-xl px-4 py-2 font-inter text-xs font-medium" style={botonClaro}>Agregar</button>
          </>
        )}
      </form>
    </div>
  );
}

function ListaIngredientes({ ingredientes, onSaved }: { ingredientes: Ingrediente[]; onSaved: () => void }) {
  return (
    <details className="rounded-2xl p-4 mt-8" style={tarjeta}>
      <summary className="font-inter text-xs uppercase tracking-widest cursor-pointer" style={{ color: "#8A8A8A" }}>
        Ingredientes ({ingredientes.length})
      </summary>
      <div className="flex flex-col gap-2 mt-4">
        {ingredientes.map((i) => (
          <div key={i.id} className="flex items-center gap-2">
            <input defaultValue={i.nombre} aria-label="Nombre del ingrediente" className={campo} style={campoStyle}
              onBlur={async (e) => {
                const v = e.target.value.trim();
                if (v && v !== i.nombre && await guardar("ingredientes", "update", { nombre: v }, i.id)) onSaved();
              }} />
            <span className="w-8 font-inter text-xs" style={{ color: "#666" }}>{i.unidad}</span>
            <button type="button" aria-label={`Eliminar ${i.nombre}`} className="font-inter text-sm px-2" style={{ color: "#E05070" }}
              onClick={async () => {
                if (!confirm(`¿Eliminar ${i.nombre}?`)) return;
                if (await guardar("ingredientes", "delete", {}, i.id, "Ese ingrediente está en una receta. Quítalo de la receta primero.")) onSaved();
              }}>✕</button>
          </div>
        ))}
      </div>
    </details>
  );
}
