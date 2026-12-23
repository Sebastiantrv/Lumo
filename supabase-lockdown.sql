-- ══════════════════════════════════════════════════════════════
-- LUMO · Cerrar el acceso público a la base
-- ══════════════════════════════════════════════════════════════
--
-- QUÉ HACE: la llave pública (anon / sb_publishable_…) deja de poder leer
-- clientes, saldos, pedidos, recetas y feedback, y de ejecutar funciones como
-- crear_pedido_atomico. Solo conserva la lectura de `configuracion`
-- (horarios, capacidad, WhatsApp de contacto). El servidor sigue entrando con
-- la llave secreta (service_role).
--
-- CUÁNDO: pégalo en el SQL Editor de Supabase DESPUÉS de desplegar el código
-- que lee por el servidor. Con el código anterior, Mi LUMO y el admin quedarían
-- vacíos.
--
-- Se puede correr varias veces. Vuelve a correrlo si creas tablas o funciones
-- nuevas, o si restauras un respaldo en un proyecto nuevo.

begin;

-- 1. RLS encendido en todo `public` y fuera las políticas anteriores.
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', r.tablename);
  end loop;
  for r in select tablename, policyname from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- 2. La llave pública no toca nada: tablas, vistas, secuencias ni funciones.
revoke all on all tables    in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

-- 3. El servidor sí.
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- 4. Única excepción: configuración operativa, sin datos personales.
do $$
begin
  if to_regclass('public.configuracion') is not null then
    grant select on public.configuracion to anon;
    create policy "Lectura pública" on public.configuracion for select to anon using (true);
  end if;
end $$;

-- 5. Que lo que se cree mañana no nazca abierto.
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;

commit;

-- Verificación: el único renglón esperado es  configuracion | anon | SELECT
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC')
order by 1, 2, 3;
