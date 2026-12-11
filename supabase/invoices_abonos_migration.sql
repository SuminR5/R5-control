-- =============================================================
-- R5 APP — Módulos de Facturas (Pedidos Facturados) y Abonos
-- Copia y pega este script en:
-- Supabase Dashboard -> SQL Editor -> New query -> Run
-- =============================================================

-- 1. Tabla de Pedidos Facturados (Facturas emitidas)
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete set null,
  process_number text default '',
  sap_order_number text default '',
  finality text not null,
  client_name text not null default 'C.V.G VENALUM, C.A.',
  subtotal_bs numeric(16, 2) not null default 0,
  bcv_rate numeric(12, 4) not null default 1,
  bcv_date date,
  amount_usd numeric(14, 2) not null default 0,
  invoice_date date not null default current_date,
  invoice_number text not null default '',
  delivery_type text not null default 'total' check (delivery_type in ('total', 'parcial')),
  status text not null default 'por_cobrar' check (status in ('por_cobrar', 'pagada')),
  notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Tabla de Abonos / Pagos recibidos (a cuenta o por factura)
create table if not exists public.abonos (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid references public.invoices(id) on delete set null,
  client_name text not null default 'C.V.G VENALUM, C.A.',
  payment_date date not null default current_date,
  amount_bs numeric(16, 2) not null default 0,
  bcv_rate numeric(12, 4) not null default 1,
  bcv_date date,
  amount_usd numeric(14, 2) not null default 0,
  method text not null default 'Transferencia Bs',
  reference text default '',
  notes text default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_invoices_date on public.invoices(invoice_date desc);
create index if not exists idx_invoices_order_id on public.invoices(order_id);
create index if not exists idx_abonos_date on public.abonos(payment_date desc);
create index if not exists idx_abonos_invoice_id on public.abonos(invoice_id);

-- Seguridad estricta: SOLO usuarios autenticados
alter table public.invoices enable row level security;
alter table public.abonos enable row level security;

revoke all on table public.invoices from anon;
revoke all on table public.abonos from anon;

grant usage on schema public to authenticated;
grant all on table public.invoices to authenticated;
grant all on table public.abonos to authenticated;

drop policy if exists "auth_only_invoices" on public.invoices;
create policy "auth_only_invoices" on public.invoices
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "auth_only_abonos" on public.abonos;
create policy "auth_only_abonos" on public.abonos
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');
