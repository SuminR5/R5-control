-- =============================================================
-- R5 APP — Esquema de base de datos para Supabase (PostgreSQL)
-- Copia y pega este archivo completo en:
-- Supabase Dashboard -> SQL Editor -> New query -> Run
-- =============================================================

-- 1. Tabla de configuración (tasa del día, preferencias)
create table if not exists public.app_settings (
  id text primary key default 'default',
  exchange_rate numeric(12, 4) not null default 60.00,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (id, exchange_rate)
values ('default', 60.00)
on conflict (id) do nothing;

-- 2. Tabla de pedidos ganados
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  client_name text not null,
  client_phone text default '',
  description text not null,
  invoice_number text default '',
  status text not null default 'pendiente'
    check (status in ('pendiente', 'en_proceso', 'entregado', 'completado', 'cancelado')),
  currency text not null default 'USD' check (currency in ('USD', 'VES')),
  amount_original numeric(14, 2) not null default 0,
  exchange_rate numeric(12, 4) not null default 1,
  amount_usd numeric(14, 2) not null default 0,
  order_date date not null default current_date,
  due_date date,
  notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Tabla de abonos / pagos recibidos por pedido
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  currency text not null default 'USD' check (currency in ('USD', 'VES')),
  amount_original numeric(14, 2) not null default 0,
  exchange_rate numeric(12, 4) not null default 1,
  amount_usd numeric(14, 2) not null default 0,
  method text not null default 'Pago Móvil',
  source_detail text default '', -- Banco, titular Zelle, referencia, etc.
  payment_date date not null default current_date,
  notes text default '',
  created_at timestamptz not null default now()
);

-- 4. Tabla de inversiones / compras (dónde, cómo y a cuánto se compró)
create table if not exists public.investments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete set null, -- Opcional: vincular a un pedido
  item_name text not null,
  supplier text not null default '', -- Dónde se compró
  payment_method text not null default 'Pago Móvil', -- Cómo se compró
  payment_detail text default '', -- Banco / cuenta / referencia
  quantity numeric(12, 2) not null default 1,
  unit_price numeric(14, 2) not null default 0,
  currency text not null default 'USD' check (currency in ('USD', 'VES')),
  amount_original numeric(14, 2) not null default 0,
  exchange_rate numeric(12, 4) not null default 1,
  amount_usd numeric(14, 2) not null default 0,
  invoice_number text default '',
  purchase_date date not null default current_date,
  notes text default '',
  created_at timestamptz not null default now()
);

-- Índices para consultas rápidas
create index if not exists idx_payments_order_id on public.payments(order_id);
create index if not exists idx_investments_order_id on public.investments(order_id);
create index if not exists idx_orders_status on public.orders(status);
create index if not exists idx_orders_date on public.orders(order_date desc);

-- =============================================================
-- Políticas de acceso (Row Level Security — SOLO AUTENTICADOS)
-- Solo usuarios autenticados en Supabase Auth pueden leer/escribir.
-- Recuerda desactivar el registro público en:
-- Authentication -> Sign In / Providers -> Allow new users to sign up: OFF
-- =============================================================
alter table public.app_settings enable row level security;
alter table public.orders enable row level security;
alter table public.payments enable row level security;
alter table public.investments enable row level security;

revoke all on table public.app_settings from anon;
revoke all on table public.orders from anon;
revoke all on table public.payments from anon;
revoke all on table public.investments from anon;

grant usage on schema public to authenticated;
grant all on table public.app_settings to authenticated;
grant all on table public.orders to authenticated;
grant all on table public.payments to authenticated;
grant all on table public.investments to authenticated;

drop policy if exists "allow_all_app_settings" on public.app_settings;
drop policy if exists "auth_only_app_settings" on public.app_settings;
create policy "auth_only_app_settings" on public.app_settings
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "allow_all_orders" on public.orders;
drop policy if exists "auth_only_orders" on public.orders;
create policy "auth_only_orders" on public.orders
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "allow_all_payments" on public.payments;
drop policy if exists "auth_only_payments" on public.payments;
create policy "auth_only_payments" on public.payments
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "allow_all_investments" on public.investments;
drop policy if exists "auth_only_investments" on public.investments;
create policy "auth_only_investments" on public.investments
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');
