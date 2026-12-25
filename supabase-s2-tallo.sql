-- LUMO · Sprint 2 «Tallo»: pedidos, saldo y acceso de miembros.
-- Córrelo ANTES de publicar el código. Se puede repetir.
begin;

-- Acceso ---------------------------------------------------------------------
alter table public.clientes add column if not exists acceso_version int not null default 1;
alter table public.clientes add column if not exists intentos_fallidos int not null default 0;
alter table public.clientes add column if not exists bloqueado_hasta timestamptz;
alter table public.clientes add column if not exists activacion_hash text;
alter table public.clientes add column if not exists activacion_expira timestamptz;
alter table public.clientes add column if not exists activacion_intentos int not null default 0;

insert into public.configuracion (clave, valor) values ('acceso_segundo_paso', 'no')
on conflict (clave) do nothing;

-- Cuenta los fallos con candado: intentos en paralelo no se saltan el límite.
create or replace function public.acceso_registrar(p_cliente uuid, p_ok boolean)
returns text language plpgsql set search_path = public as $$
declare
  v_fallos int;
  v_hasta timestamptz;
begin
  select intentos_fallidos, bloqueado_hasta into v_fallos, v_hasta
    from clientes where id = p_cliente for update;
  if v_hasta is not null and v_hasta > now() then
    return 'bloqueado';
  end if;
  if p_ok then
    update clientes set intentos_fallidos = 0, bloqueado_hasta = null where id = p_cliente;
    return 'ok';
  end if;
  v_fallos := v_fallos + 1;
  v_hasta := case when v_fallos >= 10 then now() + interval '24 hours'
                  when v_fallos >= 5 then now() + interval '15 minutes' end;
  update clientes set intentos_fallidos = v_fallos, bloqueado_hasta = v_hasta where id = p_cliente;
  return case when v_hasta is null then 'mal' else 'bloqueado' end;
end $$;

-- La clave de activación sirve una sola vez y muere al quinto intento.
create or replace function public.acceso_usar_clave(p_cliente uuid, p_hash text)
returns boolean language plpgsql set search_path = public as $$
declare
  v_hash text;
  v_expira timestamptz;
  v_intentos int;
begin
  select activacion_hash, activacion_expira, activacion_intentos into v_hash, v_expira, v_intentos
    from clientes where id = p_cliente for update;
  if v_hash is null or v_expira < now() then
    return false;
  end if;
  if v_hash = p_hash then
    update clientes set activacion_hash = null, activacion_expira = null, activacion_intentos = 0 where id = p_cliente;
    return true;
  end if;
  update clientes set activacion_intentos = v_intentos + 1,
    activacion_hash = case when v_intentos + 1 >= 5 then null else v_hash end
    where id = p_cliente;
  return false;
end $$;

-- Cancelaciones ---------------------------------------------------------------
alter table public.pedidos add column if not exists devolver_saldo boolean;
alter table public.pedidos add column if not exists cancelado_por text;
alter table public.pedidos add column if not exists cancelado_mensaje text;
alter table public.pedidos add column if not exists aviso_cancelacion boolean not null default false;
alter table public.pedidos drop constraint if exists pedidos_cancelado_mensaje_largo;
alter table public.pedidos add constraint pedidos_cancelado_mensaje_largo
  check (cancelado_mensaje is null or char_length(cancelado_mensaje) <= 200);

-- Si un pedido revive, se olvida la cancelación anterior.
create or replace function public.pedido_limpiar_cancelacion()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.estado not in ('cancelado', 'eliminado') then
    new.devolver_saldo := null;
    new.cancelado_por := null;
    new.cancelado_mensaje := null;
    new.aviso_cancelacion := false;
  end if;
  return new;
end $$;
drop trigger if exists pedidos_limpiar_cancelacion on public.pedidos;
create trigger pedidos_limpiar_cancelacion before update of estado on public.pedidos
  for each row execute function public.pedido_limpiar_cancelacion();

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
    -- Antes de preparar se devuelve solo; ya preparado, solo si el admin lo decide.
    if coalesce(new.devolver_saldo, false)
       or (tg_op = 'UPDATE' and old.estado in ('pendiente', 'confirmado')) then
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

drop trigger if exists pedidos_sincronizar_cobro on public.pedidos;
create trigger pedidos_sincronizar_cobro
  after insert or update of estado, cantidad, formula_id, presentacion_id, es_regalo, descuento, precio_unitario, cliente_id, devolver_saldo
  on public.pedidos
  for each row execute function public.pedido_sincronizar_cobro();

-- El miembro cancela o mueve su pedido (la hora límite la revisa el servidor).
create or replace function public.miembro_cancelar_pedido(p_token uuid)
returns void language plpgsql set search_path = public as $$
begin
  perform 1 from pedidos where token = p_token for update;
  if not exists (select 1 from pedidos where token = p_token and estado not in ('cancelado', 'eliminado')) then
    raise exception 'Este pedido ya no está activo.';
  end if;
  if exists (select 1 from pedidos where token = p_token
             and estado not in ('pendiente', 'confirmado', 'cancelado', 'eliminado')) then
    raise exception 'Este pedido ya no admite cambios.';
  end if;
  update pedidos set estado = 'cancelado', cancelado_por = 'miembro'
    where token = p_token and estado in ('pendiente', 'confirmado');
end $$;

create or replace function public.miembro_mover_pedido(p_token uuid, p_dia date)
returns void language plpgsql set search_path = public as $$
declare
  v_nuevo numeric;
  v_usado numeric;
  v_capacidad numeric;
  r record;
begin
  perform 1 from pedidos where token = p_token for update;
  if not exists (select 1 from pedidos where token = p_token and estado not in ('cancelado', 'eliminado')) then
    raise exception 'Este pedido ya no está activo.';
  end if;
  if exists (select 1 from pedidos where token = p_token
             and estado not in ('pendiente', 'confirmado', 'cancelado', 'eliminado')) then
    raise exception 'Este pedido ya no admite cambios.';
  end if;

  perform pg_advisory_xact_lock(hashtext('lumo:dia:' || p_dia::text));
  select sum(cantidad * cupo_unitario) into v_nuevo
    from pedidos where token = p_token and estado in ('pendiente', 'confirmado');
  select valor::numeric into v_capacidad from configuracion where clave = 'capacidad_diaria';
  if v_capacidad is not null and v_capacidad > 0 then
    select coalesce(sum(cantidad * cupo_unitario), 0) into v_usado from pedidos
      where dia_entrega = p_dia and token is distinct from p_token and estado not in ('cancelado', 'eliminado');
    if v_usado + v_nuevo > v_capacidad then
      raise exception 'Ese día ya no tiene lugar suficiente.';
    end if;
  end if;
  for r in
    select f.id, f.nombre, f.cupo_diario, sum(p.cantidad * p.cupo_unitario) as pedido
    from pedidos p join formulas f on f.id = p.formula_id
    where p.token = p_token and p.estado in ('pendiente', 'confirmado') and f.cupo_diario is not null
    group by f.id, f.nombre, f.cupo_diario
  loop
    select coalesce(sum(cantidad * cupo_unitario), 0) into v_usado from pedidos
      where formula_id = r.id and dia_entrega = p_dia and token is distinct from p_token
        and estado not in ('cancelado', 'eliminado');
    if v_usado + r.pedido > r.cupo_diario then
      raise exception 'Ese día ya no tiene lugar para %.', r.nombre;
    end if;
  end loop;

  update pedidos set dia_entrega = p_dia,
    tipo_pedido = case when extract(dow from p_dia) = 0 then 'domingo' else 'normal' end
    where token = p_token and estado in ('pendiente', 'confirmado');
end $$;

-- Saldo: el historial no se edita; los errores se corrigen con otro movimiento.
alter table public.movimientos_balance add column if not exists anula_id uuid references public.movimientos_balance(id);
create unique index if not exists movimientos_anula_unico on public.movimientos_balance (anula_id) where anula_id is not null;
alter table public.movimientos_balance drop constraint if exists movimientos_origen_check;
alter table public.movimientos_balance add constraint movimientos_origen_check
  check (origen is null or origen in ('pago', 'regalo', 'anulacion', 'reembolso'));
alter table public.movimientos_balance drop constraint if exists movimientos_reembolso_con_metodo;
alter table public.movimientos_balance add constraint movimientos_reembolso_con_metodo
  check (origen is distinct from 'reembolso' or metodo_pago is not null);

create or replace function public.movimiento_validar()
returns trigger language plpgsql set search_path = public as $$
declare
  o public.movimientos_balance%rowtype;
  v_saldo numeric;
  v_pagado numeric;
  v_devuelto numeric;
begin
  if new.tipo = 'recarga' and new.monto <= 0 then
    raise exception 'Una recarga debe ser mayor a cero.';
  end if;
  if new.origen is distinct from 'anulacion' and new.origen is distinct from 'reembolso' then
    new.anula_id := null;
    return new;
  end if;

  perform 1 from clientes where id = new.cliente_id for update;
  if char_length(trim(coalesce(new.descripcion, ''))) < 3 then
    raise exception 'Escribe el motivo.';
  end if;
  select coalesce(sum(monto), 0) into v_saldo from movimientos_balance where cliente_id = new.cliente_id;
  select coalesce(sum(m.monto), 0) into v_pagado from movimientos_balance m
    where m.cliente_id = new.cliente_id and m.tipo = 'recarga' and m.origen = 'pago'
      and not exists (select 1 from movimientos_balance a where a.anula_id = m.id);
  select coalesce(-sum(monto), 0) into v_devuelto from movimientos_balance
    where cliente_id = new.cliente_id and origen = 'reembolso';
  new.tipo := 'ajuste';
  new.referencia_pedido := null;

  if new.origen = 'anulacion' then
    select * into o from movimientos_balance
      where id = new.anula_id and cliente_id = new.cliente_id and tipo = 'recarga';
    if not found then
      raise exception 'Solo se puede anular una recarga de este miembro.';
    end if;
    if exists (select 1 from movimientos_balance where anula_id = o.id) then
      raise exception 'Esa recarga ya estaba anulada.';
    end if;
    if v_saldo - o.monto < 0 then
      raise exception 'Ya gastó parte de ese saldo. Registra primero la recarga correcta y vuelve a anular.';
    end if;
    if o.origen = 'pago' and v_pagado - o.monto < v_devuelto then
      raise exception 'No se puede anular: ya le reembolsaste dinero de esa recarga.';
    end if;
    new.monto := -o.monto;
    new.metodo_pago := o.metodo_pago;
    update movimientos_balance set aviso_pendiente = false where id = o.id;
  else
    new.anula_id := null;
    if new.monto >= 0 then
      raise exception 'El reembolso debe restar saldo.';
    end if;
    -- El saldo regalado nunca se convierte en dinero.
    if -new.monto > least(v_saldo, v_pagado - v_devuelto) then
      raise exception 'Máximo a reembolsar: $%.', greatest(0, least(v_saldo, v_pagado - v_devuelto));
    end if;
  end if;
  return new;
end $$;
drop trigger if exists movimientos_validar on public.movimientos_balance;
create trigger movimientos_validar before insert on public.movimientos_balance
  for each row execute function public.movimiento_validar();

revoke execute on function
  public.acceso_registrar(uuid, boolean), public.acceso_usar_clave(uuid, text),
  public.pedido_limpiar_cancelacion(), public.pedido_sincronizar_cobro(), public.movimiento_validar(),
  public.miembro_cancelar_pedido(uuid), public.miembro_mover_pedido(uuid, date)
  from public, anon, authenticated;
grant execute on function
  public.acceso_registrar(uuid, boolean), public.acceso_usar_clave(uuid, text),
  public.miembro_cancelar_pedido(uuid), public.miembro_mover_pedido(uuid, date)
  to service_role;

commit;

select 'Tallo aplicado' as resultado,
  (select count(*) from public.clientes) as miembros,
  (select coalesce(sum(monto), 0) from public.movimientos_balance) as saldo_total;
