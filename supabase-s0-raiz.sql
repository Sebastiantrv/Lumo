-- ══════════════════════════════════════════════════════════════
-- LUMO · Sprint 0 «Raíz»: las reglas del dinero viven en la base
-- ══════════════════════════════════════════════════════════════
--
-- * Todo pedido cobra del saldo, lo cree el miembro o el admin (salvo regalo).
-- * Cancelar o eliminar antes de prepararlo devuelve lo que SÍ se cobró.
-- * Cada pedido guarda su precio: subir precios no reescribe el pasado.
-- * Cada recarga dice si fue pago (y cómo) o regalo.
-- * Un miembro con historial de saldo ya no se puede borrar.
--
-- Córrelo en el SQL Editor y publica el código nuevo enseguida. Se puede
-- repetir. Sustituye a supabase-fix-reservas.sql: no vuelvas a correr aquél.

begin;

-- 1. Columnas nuevas ------------------------------------------------------
alter table public.pedidos add column if not exists precio_unitario numeric;
-- Los pedidos que ya existían quedan fuera del cobro automático (false).
alter table public.pedidos add column if not exists cobrar boolean not null default false;
alter table public.pedidos alter column cobrar set default true;
update public.pedidos p set precio_unitario = f.precio
  from public.formulas f where f.id = p.formula_id and p.precio_unitario is null;

alter table public.movimientos_balance add column if not exists origen text;
alter table public.movimientos_balance add column if not exists metodo_pago text;
update public.movimientos_balance set origen = 'regalo'
  where tipo = 'recarga' and origen is null and descripcion ilike '%cortes%';

alter table public.movimientos_balance drop constraint if exists movimientos_origen_check;
alter table public.movimientos_balance add constraint movimientos_origen_check
  check (origen is null or origen in ('pago', 'regalo'));
alter table public.movimientos_balance drop constraint if exists movimientos_metodo_check;
alter table public.movimientos_balance add constraint movimientos_metodo_check
  check (metodo_pago is null or metodo_pago in ('transferencia', 'efectivo', 'tarjeta'));
alter table public.movimientos_balance drop constraint if exists movimientos_pago_con_metodo;
alter table public.movimientos_balance add constraint movimientos_pago_con_metodo
  check (origen is distinct from 'pago' or metodo_pago is not null);

-- 2. El historial de saldo no se borra junto con el miembro ---------------
alter table public.movimientos_balance drop constraint if exists movimientos_balance_cliente_id_fkey;
alter table public.movimientos_balance add constraint movimientos_balance_cliente_id_fkey
  foreign key (cliente_id) references public.clientes(id) on delete restrict;

-- 3. Cada pedido guarda el precio con el que se vendió --------------------
create or replace function public.pedido_fijar_precio()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.precio_unitario is null then
      select precio into new.precio_unitario from formulas where id = new.formula_id;
    end if;
  elsif new.formula_id is distinct from old.formula_id then
    select precio into new.precio_unitario from formulas where id = new.formula_id;
  end if;
  return new;
end $$;

drop trigger if exists pedidos_fijar_precio on public.pedidos;
create trigger pedidos_fijar_precio before insert or update of formula_id on public.pedidos
  for each row execute function public.pedido_fijar_precio();

-- 4. El saldo siempre cuadra con el pedido --------------------------------
--    Compara lo que debería estar cobrado con lo que ya se cobró y escribe
--    solo la diferencia. Así nunca se cobra ni se devuelve dos veces.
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
    end || new.cantidad || 'x ' || coalesce(v_formula, 'pedido'),
    new.id
  );
  return null;
end $$;

drop trigger if exists pedidos_sincronizar_cobro on public.pedidos;
create trigger pedidos_sincronizar_cobro
  after insert or update of estado, cantidad, formula_id, es_regalo, descuento, precio_unitario, cliente_id
  on public.pedidos
  for each row execute function public.pedido_sincronizar_cobro();

-- 5. La reserva del miembro ya no cobra por su cuenta: cobra el trigger ----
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
  v_linea jsonb;
  v_precio numeric;
  v_cantidad int;
  v_token uuid := gen_random_uuid();
  v_botellas_dia int;
  v_capacidad int;
  v_pedido_id uuid;
  v_resultado jsonb := '[]'::jsonb;
  v_nuevas_botellas int := 0;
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
    select precio into v_precio from formulas where id = (v_linea->>'formula_id')::uuid;
    if not found then
      raise exception 'Fórmula no encontrada: %', v_linea->>'formula_id';
    end if;
    v_total := v_total + v_precio * v_cantidad;
    v_nuevas_botellas := v_nuevas_botellas + v_cantidad;
  end loop;

  if v_nuevas_botellas = 0 then
    raise exception 'Cantidad inválida';
  end if;

  select coalesce(sum(monto), 0) into v_balance
    from movimientos_balance where cliente_id = p_cliente_id;
  if v_balance < v_total then
    raise exception 'Balance insuficiente. Tienes $% pero necesitas $%.', v_balance, v_total;
  end if;

  if p_capacidad_check then
    perform pg_advisory_xact_lock(hashtext('lumo:dia:' || p_dia_entrega::text));
    select valor::int into v_capacidad from configuracion where clave = 'capacidad_diaria';
    if v_capacidad is not null and v_capacidad > 0 then
      select coalesce(sum(cantidad), 0) into v_botellas_dia
        from pedidos
        where dia_entrega = p_dia_entrega and estado not in ('cancelado', 'eliminado');
      if v_botellas_dia + v_nuevas_botellas > v_capacidad then
        raise exception 'Esta mañana acaba de llenarse. Solo quedan % lugares.',
          greatest(0, v_capacidad - v_botellas_dia);
      end if;
    end if;
  end if;

  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    insert into pedidos (cliente_id, formula_id, cantidad, dia_entrega, tipo_pedido, token)
      values (p_cliente_id, (v_linea->>'formula_id')::uuid, (v_linea->>'cantidad')::int, p_dia_entrega,
              case when extract(dow from p_dia_entrega) = 0 then 'domingo' else 'normal' end, v_token)
      returning id into v_pedido_id;
    v_resultado := v_resultado || jsonb_build_object('pedido_id', v_pedido_id);
  end loop;

  return jsonb_build_object('ok', true, 'token', v_token,
    'balance_restante', v_balance - v_total, 'pedidos', v_resultado);
end;
$function$;

-- Las funciones nuevas nacen ejecutables por cualquiera: se cierran.
revoke execute on function public.pedido_fijar_precio(), public.pedido_sincronizar_cobro()
  from public, anon, authenticated;

commit;

select 'Raíz aplicado' as resultado,
  (select count(*) from pg_trigger where tgname in ('pedidos_fijar_precio', 'pedidos_sincronizar_cobro')) as reglas,
  (select coalesce(sum(monto), 0) from public.movimientos_balance) as saldo_total;
