-- LUMO · S0.1 «Rocío»: aviso de regalo. Solo agrega columnas; se puede repetir.
begin;

alter table public.movimientos_balance add column if not exists mensaje text;
alter table public.movimientos_balance add column if not exists aviso_pendiente boolean not null default false;

alter table public.movimientos_balance drop constraint if exists movimientos_mensaje_largo;
alter table public.movimientos_balance add constraint movimientos_mensaje_largo
  check (mensaje is null or char_length(mensaje) <= 140);

commit;

select 'Rocío aplicado' as resultado;
