-- LUMO · Sprint 1 «Semilla»: el catálogo se administra desde /admin/productos.
-- Córrelo ANTES de publicar el código. Se puede repetir.
begin;

-- Productos ----------------------------------------------------------------
alter table public.formulas add column if not exists subtitulo text;
alter table public.formulas add column if not exists descripcion text;
alter table public.formulas add column if not exists imagen_url text;
alter table public.formulas add column if not exists estado text not null default 'disponible';
alter table public.formulas add column if not exists orden int not null default 0;
alter table public.formulas add column if not exists cupo_diario numeric;
alter table public.formulas drop constraint if exists formulas_estado_check;
alter table public.formulas add constraint formulas_estado_check check (estado in ('disponible', 'agotado', 'oculto'));
alter table public.formulas drop constraint if exists formulas_cupo_check;
alter table public.formulas add constraint formulas_cupo_check check (cupo_diario is null or cupo_diario > 0);

update public.formulas set
  orden = 1, subtitulo = coalesce(subtitulo, 'Ligero, herbal y cítrico.'),
  descripcion = coalesce(descripcion, 'Ligero, herbal y fresco.'),
  imagen_url = coalesce(imagen_url, '/bottle-verde.png') where slug = 'verde';
update public.formulas set
  orden = 2, subtitulo = coalesce(subtitulo, 'Profundo, fresco y dulce.'),
  descripcion = coalesce(descripcion, 'Profundo, terroso y naturalmente dulce.'),
  imagen_url = coalesce(imagen_url, '/bottle-rojo.png') where slug = 'rojo';
update public.formulas set
  orden = 3, subtitulo = coalesce(subtitulo, 'Brillante y refrescante.'),
  descripcion = coalesce(descripcion, 'Brillante, jugoso e hidratante.'),
  imagen_url = coalesce(imagen_url, '/bottle-tropical.png') where slug = 'tropical';

-- Presentaciones (tamaños) -------------------------------------------------
create table if not exists public.presentaciones (
  id uuid primary key default gen_random_uuid(),
  formula_id uuid not null references public.formulas(id) on delete cascade,
  nombre text not null,
  ml int,
  precio numeric not null check (precio >= 0),
  cupo numeric not null default 1 check (cupo > 0),
  factor_receta numeric not null default 1 check (factor_receta > 0),
  activa boolean not null default true,
  orden int not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists presentaciones_nombre_unico on public.presentaciones (formula_id, lower(nombre));
alter table public.presentaciones enable row level security;
revoke all on public.presentaciones from public, anon, authenticated;
grant all on public.presentaciones to service_role;

insert into public.presentaciones (formula_id, nombre, ml, precio)
select f.id, 'Botella 350 ml', 350, coalesce(f.precio, 85) from public.formulas f
where not exists (select 1 from public.presentaciones p where p.formula_id = f.id);

-- Recetas: un ingrediente por producto, y no se borra un ingrediente en uso --
create unique index if not exists ingredientes_nombre_unico on public.ingredientes (lower(nombre));
create unique index if not exists recetas_producto_ingrediente on public.recetas (formula_id, ingrediente_id);
alter table public.recetas drop constraint if exists recetas_ingrediente_id_fkey;
alter table public.recetas add constraint recetas_ingrediente_id_fkey
  foreign key (ingrediente_id) references public.ingredientes(id) on delete restrict;

-- Pedidos: recuerdan su presentación ---------------------------------------
-- Borrar un producto con pedidos los dejaba sin producto. Ahora se impide.
alter table public.pedidos drop constraint if exists pedidos_formula_id_fkey;
alter table public.pedidos add constraint pedidos_formula_id_fkey
  foreign key (formula_id) references public.formulas(id) on delete restrict;
alter table public.pedidos add column if not exists presentacion_id uuid references public.presentaciones(id) on delete restrict;
alter table public.pedidos add column if not exists presentacion_nombre text;
alter table public.pedidos add column if not exists cupo_unitario numeric not null default 1;

update public.pedidos o set presentacion_id = p.id, presentacion_nombre = p.nombre, cupo_unitario = p.cupo
from (select distinct on (formula_id) id, formula_id, nombre, cupo from public.presentaciones
      order by formula_id, orden, precio desc) p
where o.formula_id = p.formula_id and o.presentacion_id is null;

create or replace function public.pedido_fijar_precio()
returns trigger language plpgsql set search_path = public as $$
declare
  v public.presentaciones%rowtype;
  v_cambia_producto boolean := false;
begin
  if tg_op = 'UPDATE' then
    v_cambia_producto := new.formula_id is distinct from old.formula_id;
    if not v_cambia_producto and new.presentacion_id is not distinct from old.presentacion_id then
      return new;
    end if;
    -- Al cambiar de producto se busca el mismo tamaño.
    if v_cambia_producto and new.presentacion_id is not distinct from old.presentacion_id then
      select id into new.presentacion_id from presentaciones where formula_id = new.formula_id
        order by (nombre = old.presentacion_nombre) desc, activa desc, orden, precio desc limit 1;
    end if;
  end if;

  if new.presentacion_id is null then
    select id into new.presentacion_id from presentaciones where formula_id = new.formula_id
      order by activa desc, orden, precio desc limit 1;
  end if;

  if new.presentacion_id is null then
    if new.precio_unitario is null then
      select precio into new.precio_unitario from formulas where id = new.formula_id;
    end if;
    return new;
  end if;

  select * into v from presentaciones where id = new.presentacion_id and formula_id = new.formula_id;
  if not found then
    raise exception 'La presentación no corresponde a ese producto';
  end if;
  if tg_op = 'UPDATE' or new.precio_unitario is null then
    new.precio_unitario := v.precio;
  end if;
  new.presentacion_nombre := v.nombre;
  new.cupo_unitario := v.cupo;
  return new;
end $$;

drop trigger if exists pedidos_fijar_precio on public.pedidos;
create trigger pedidos_fijar_precio before insert or update of formula_id, presentacion_id on public.pedidos
  for each row execute function public.pedido_fijar_precio();

-- El historial del miembro dice también el tamaño.
create or replace function public.pedido_sincronizar_cobro()
returns trigger language plpgsql set search_path = public as $$
declare
  v_neto numeric;
  v_objetivo numeric;
  v_delta numeric;
  v_saldo numeric;
  v_formula text;
  v_cancelado boolean := new.estado in ('cancelado', 'eliminado');
begin
  if new.cliente_id is null or not new.cobrar then
    return null;
  end if;

  -- Candado por miembro: dos cambios simultáneos hacen fila.
  perform 1 from clientes where id = new.cliente_id for update;

  select coalesce(sum(monto), 0) into v_neto
    from movimientos_balance where referencia_pedido = new.id;

  if v_cancelado then
    -- Solo se devuelve si aún no se había preparado.
    if tg_op = 'UPDATE' and old.estado in ('pendiente', 'confirmado') then
      v_objetivo := 0;
    else
      return null;
    end if;
  elsif coalesce(new.es_regalo, false) then
    v_objetivo := 0;
  else
    v_objetivo := -round(coalesce(new.precio_unitario, 0) * new.cantidad
                         * (1 - coalesce(new.descuento, 0)::numeric / 100), 2);
  end if;

  v_delta := v_objetivo - v_neto;
  if v_delta = 0 then
    return null;
  end if;

  if v_delta < 0 then
    select coalesce(sum(monto), 0) into v_saldo
      from movimientos_balance where cliente_id = new.cliente_id;
    if v_saldo + v_delta < 0 then
      raise exception 'Balance insuficiente. Tiene $% y faltan $%. Registra una recarga o márcalo como regalo.',
        v_saldo, -(v_saldo + v_delta);
    end if;
  end if;

  select nombre into v_formula from formulas where id = new.formula_id;

  insert into movimientos_balance (cliente_id, tipo, monto, descripcion, referencia_pedido)
  values (
    new.cliente_id,
    case when v_delta < 0 then 'cargo' else 'ajuste' end,
    v_delta,
    case
      when v_cancelado then 'Balance LUMO por pedido cancelado: '
      when v_neto = 0 and v_delta < 0 then 'Entrega: '
      else 'Ajuste de pedido: '
    end || new.cantidad || 'x ' || coalesce(v_formula, 'pedido')
      || coalesce(' · ' || new.presentacion_nombre, ''),
    new.id
  );
  return null;
end $$;

-- El cobro también debe recalcularse al cambiar de presentación.
drop trigger if exists pedidos_sincronizar_cobro on public.pedidos;
create trigger pedidos_sincronizar_cobro
  after insert or update of estado, cantidad, formula_id, presentacion_id, es_regalo, descuento, precio_unitario, cliente_id
  on public.pedidos
  for each row execute function public.pedido_sincronizar_cobro();

-- Reserva del miembro: producto disponible, presentación activa y cupo -----
create or replace function public.crear_pedido_atomico(
  p_cliente_id uuid,
  p_lineas jsonb,
  p_dia_entrega date,
  p_capacidad_check boolean default true
)
returns jsonb language plpgsql set search_path = public as $function$
declare
  v_balance numeric;
  v_total numeric := 0;
  v_cupo_total numeric := 0;
  v_linea jsonb;
  v_cantidad int;
  v_producto public.formulas%rowtype;
  v_pres public.presentaciones%rowtype;
  v_resueltas jsonb := '[]'::jsonb;
  v_token uuid := gen_random_uuid();
  v_usado numeric;
  v_capacidad numeric;
  v_pedido_id uuid;
  v_resultado jsonb := '[]'::jsonb;
  r record;
begin
  perform 1 from clientes where id = p_cliente_id and activo = true for update;
  if not found then
    raise exception 'Miembro no encontrado o inactivo';
  end if;

  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    v_cantidad := (v_linea->>'cantidad')::int;
    if v_cantidad is null or v_cantidad < 1 then
      raise exception 'Cantidad inválida';
    end if;
    select * into v_producto from formulas where id = (v_linea->>'formula_id')::uuid;
    if not found or v_producto.estado <> 'disponible' then
      raise exception 'Ese producto ya no está disponible';
    end if;
    select * into v_pres from presentaciones
      where formula_id = v_producto.id and activa
        and ((v_linea->>'presentacion_id') is null or id = (v_linea->>'presentacion_id')::uuid)
      order by orden, precio desc limit 1;
    if not found then
      raise exception 'Esa presentación ya no está disponible';
    end if;
    v_total := v_total + v_pres.precio * v_cantidad;
    v_cupo_total := v_cupo_total + v_pres.cupo * v_cantidad;
    v_resueltas := v_resueltas || jsonb_build_object('formula_id', v_producto.id,
      'presentacion_id', v_pres.id, 'cantidad', v_cantidad, 'cupo', v_pres.cupo * v_cantidad);
  end loop;

  if jsonb_array_length(v_resueltas) = 0 then
    raise exception 'Cantidad inválida';
  end if;

  select coalesce(sum(monto), 0) into v_balance
    from movimientos_balance where cliente_id = p_cliente_id;
  if v_balance < v_total then
    raise exception 'Balance insuficiente. Tienes $% pero necesitas $%.', v_balance, v_total;
  end if;

  if p_capacidad_check then
    perform pg_advisory_xact_lock(hashtext('lumo:dia:' || p_dia_entrega::text));
    select valor::numeric into v_capacidad from configuracion where clave = 'capacidad_diaria';
    if v_capacidad is not null and v_capacidad > 0 then
      select coalesce(sum(cantidad * cupo_unitario), 0) into v_usado
        from pedidos where dia_entrega = p_dia_entrega and estado not in ('cancelado', 'eliminado');
      if v_usado + v_cupo_total > v_capacidad then
        raise exception 'Esta mañana acaba de llenarse. Solo quedan % lugares.', greatest(0, v_capacidad - v_usado);
      end if;
    end if;

    for r in
      select f.id, f.nombre, f.cupo_diario, sum(x.cupo) as pedido
      from jsonb_to_recordset(v_resueltas) as x(formula_id uuid, cupo numeric)
      join formulas f on f.id = x.formula_id
      where f.cupo_diario is not null
      group by f.id, f.nombre, f.cupo_diario
    loop
      select coalesce(sum(cantidad * cupo_unitario), 0) into v_usado
        from pedidos
        where formula_id = r.id and dia_entrega = p_dia_entrega and estado not in ('cancelado', 'eliminado');
      if v_usado + r.pedido > r.cupo_diario then
        raise exception 'De % solo quedan % lugares ese día.', r.nombre, greatest(0, r.cupo_diario - v_usado);
      end if;
    end loop;
  end if;

  for v_linea in select value from jsonb_array_elements(v_resueltas) loop
    insert into pedidos (cliente_id, formula_id, presentacion_id, cantidad, dia_entrega, tipo_pedido, token)
      values (p_cliente_id, (v_linea->>'formula_id')::uuid, (v_linea->>'presentacion_id')::uuid,
              (v_linea->>'cantidad')::int, p_dia_entrega,
              case when extract(dow from p_dia_entrega) = 0 then 'domingo' else 'normal' end, v_token)
      returning id into v_pedido_id;
    v_resultado := v_resultado || jsonb_build_object('pedido_id', v_pedido_id);
  end loop;

  return jsonb_build_object('ok', true, 'token', v_token,
    'balance_restante', v_balance - v_total, 'pedidos', v_resultado);
end;
$function$;

-- Fotos de productos (lectura pública; solo el servidor puede subir) -------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('productos', 'productos', true, 4194304, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

revoke execute on function public.pedido_fijar_precio(), public.pedido_sincronizar_cobro() from public, anon, authenticated;

commit;

select 'Semilla aplicada' as resultado,
  (select count(*) from public.formulas) as productos,
  (select count(*) from public.presentaciones) as presentaciones;
