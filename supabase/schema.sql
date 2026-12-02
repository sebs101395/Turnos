-- Mis Turnos: esquema de Supabase.
-- Ejecutar una vez en Supabase: SQL Editor → New query → pegar todo → Run.

-- Una fila por usuaria con todo su documento (turnos, notas, ajustes, tipos de turno).
create table if not exists public.user_data (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  doc        jsonb not null,
  version    bigint not null default 1,
  updated_at timestamptz not null default now()
);

-- Seguridad: cada cuenta solo puede leer y escribir su propia fila.
alter table public.user_data enable row level security;

drop policy if exists "leer mis datos" on public.user_data;
create policy "leer mis datos" on public.user_data
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "crear mis datos" on public.user_data;
create policy "crear mis datos" on public.user_data
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "actualizar mis datos" on public.user_data;
create policy "actualizar mis datos" on public.user_data
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Permisos de la tabla: los proyectos nuevos de Supabase no los dan por defecto.
-- Solo usuarios con sesión; las políticas de arriba los limitan a su propia fila.
grant usage on schema public to authenticated;
grant select, insert, update on public.user_data to authenticated;

-- Los usuarios anónimos no tienen ningún acceso a la tabla.
revoke all on public.user_data from anon;

-- "Eliminar mi cuenta y mis datos": borra el usuario; su fila se borra en cascada.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'No autenticado';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
