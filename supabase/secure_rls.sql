-- =============================================================
-- R5 APP — BLOQUEO DE SEGURIDAD (SOLO USUARIO AUTENTICADO)
-- Ejecuta este script en:
-- Supabase Dashboard -> SQL Editor -> New query -> Run
--
-- Antes o después de correrlo:
-- 1. Ve a Authentication -> Users -> Add user -> Create new user
--    (crea tu único usuario con tu correo y contraseña segura,
--    marcando "Auto Confirm User").
-- 2. Ve a Authentication -> Sign In / Providers -> Email
--    y DESACTIVA "Allow new users to sign up" (o en Sign In / Up)
--    para que nadie más pueda registrarse.
-- =============================================================

-- 1. Revocar todo permiso al rol público (anon)
revoke all on table public.app_settings from anon;
revoke all on table public.orders from anon;
revoke all on table public.payments from anon;
revoke all on table public.investments from anon;

-- 2. Otorgar permisos únicamente a usuarios autenticados
grant usage on schema public to authenticated;
grant all on table public.app_settings to authenticated;
grant all on table public.orders to authenticated;
grant all on table public.payments to authenticated;
grant all on table public.investments to authenticated;

-- 3. Asegurar que Row Level Security esté activo
alter table public.app_settings enable row level security;
alter table public.orders enable row level security;
alter table public.payments enable row level security;
alter table public.investments enable row level security;

-- 4. Eliminar políticas abiertas anteriores
drop policy if exists "allow_all_app_settings" on public.app_settings;
drop policy if exists "allow_all_orders" on public.orders;
drop policy if exists "allow_all_payments" on public.payments;
drop policy if exists "allow_all_investments" on public.investments;

-- 5. Crear políticas estrictas: SOLO sesiones autenticadas
drop policy if exists "auth_only_app_settings" on public.app_settings;
create policy "auth_only_app_settings" on public.app_settings
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "auth_only_orders" on public.orders;
create policy "auth_only_orders" on public.orders
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "auth_only_payments" on public.payments;
create policy "auth_only_payments" on public.payments
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "auth_only_investments" on public.investments;
create policy "auth_only_investments" on public.investments
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');
