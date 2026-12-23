-- ══════════════════════════════════════════════════════════════
-- LUMO · Arreglar la función de reservas (crear_pedido_atomico)
-- ══════════════════════════════════════════════════════════════
--
-- La versión anterior fallaba SIEMPRE con
--   "FOR UPDATE is not allowed with aggregate functions"
-- así que ninguna reserva de Mi LUMO se podía confirmar. Además contaba los
-- pedidos eliminados como cupo ocupado.
--
-- Pégalo en el SQL Editor de Supabase. Se puede correr varias veces y conserva
-- los permisos que ya tenga la función.

create or replace function public.crear_pedido_atomico(
  p_cliente_id uuid,
  p_lineas jsonb,
  p_dia_entrega date,
  p_capacidad_check boolean default true
)
returns jsonb
language plpgsql
set search_path = public
as $function$
declare
  v_balance numeric;
  v_total numeric := 0;
  v_linea jsonb;
  v_formula record;
  v_cantidad int;
  v_token uuid;
  v_botellas_dia int;
  v_capacidad int;
  v_pedido_id uuid;
  v_resultado jsonb := '[]'::jsonb;
  v_tipo_pedido text;
  v_nuevas_botellas int := 0;
begin
  -- Candado por miembro: dos reservas simultáneas de la misma persona hacen
  -- fila, así no se gasta el mismo saldo dos veces.
  perform 1 from clientes where id = p_cliente_id and activo = true for update;
  if not found then
    raise exception 'Miembro no encontrado o inactivo';
  end if;

  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    v_cantidad := (v_linea->>'cantidad')::int;
    if v_cantidad is null or v_cantidad < 1 then
      raise exception 'Cantidad inválida';
    end if;
    select id, precio, nombre into v_formula
      from formulas where id = (v_linea->>'formula_id')::uuid;
    if not found then
      raise exception 'Fórmula no encontrada: %', v_linea->>'formula_id';
    end if;
    v_total := v_total + v_formula.precio * v_cantidad;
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
    -- Candado por día: el cupo se revisa y se ocupa sin que otra reserva se cuele.
    perform pg_advisory_xact_lock(hashtext('lumo:dia:' || p_dia_entrega::text));

    select valor::int into v_capacidad
      from configuracion where clave = 'capacidad_diaria';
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

  v_token := gen_random_uuid();
  v_tipo_pedido := case when extract(dow from p_dia_entrega) = 0 then 'domingo' else 'normal' end;

  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    v_cantidad := (v_linea->>'cantidad')::int;
    select id, precio, nombre into v_formula
      from formulas where id = (v_linea->>'formula_id')::uuid;

    insert into pedidos (cliente_id, formula_id, cantidad, dia_entrega, tipo_pedido, token)
      values (p_cliente_id, v_formula.id, v_cantidad, p_dia_entrega, v_tipo_pedido, v_token)
      returning id into v_pedido_id;

    insert into movimientos_balance (cliente_id, tipo, monto, descripcion, referencia_pedido)
      values (p_cliente_id, 'cargo', -(v_formula.precio * v_cantidad),
              'Entrega: ' || v_cantidad || 'x ' || v_formula.nombre, v_pedido_id);

    v_resultado := v_resultado || jsonb_build_object('pedido_id', v_pedido_id);
  end loop;

  return jsonb_build_object(
    'ok', true,
    'token', v_token,
    'balance_restante', v_balance - v_total,
    'pedidos', v_resultado
  );
end;
$function$;
