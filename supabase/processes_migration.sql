-- =============================================================
-- R5 APP — Tabla de Procesos / Licitaciones (CVG Venalum y otros)
-- Copia y pega este script en:
-- Supabase Dashboard -> SQL Editor -> New query -> Run
-- =============================================================

create table if not exists public.processes (
  id uuid primary key default gen_random_uuid(),
  process_number text not null,
  petition_number text default '',
  process_type text not null default 'Contratación Directa',
  title text not null,
  entity text not null default 'C.V.G VENALUM, C.A.',
  status text not null default 'por_cotizar'
    check (status in ('por_cotizar', 'cotizado', 'entregado', 'ganado', 'perdido', 'descartado')),
  deadline_date date,
  presentation_date date,
  bcv_rate numeric(12, 4) not null default 0,
  bcv_date date,
  base_budget_bs numeric(16, 2) not null default 0,
  offer_base_bs numeric(16, 2) not null default 0,
  analyst_name text default '',
  analyst_contact text default '',
  items jsonb not null default '[]'::jsonb,
  google_doc_url text default '',
  notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_processes_deadline on public.processes(deadline_date asc);
create index if not exists idx_processes_status on public.processes(status);

-- Seguridad estricta: SOLO usuarios autenticados
alter table public.processes enable row level security;

revoke all on table public.processes from anon;
grant usage on schema public to authenticated;
grant all on table public.processes to authenticated;

drop policy if exists "auth_only_processes" on public.processes;
create policy "auth_only_processes" on public.processes
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');
