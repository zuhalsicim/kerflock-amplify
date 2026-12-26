-- migrations/20261226151500_create_kerflock_quotes.sql
-- Amplify Gen 3 Managed PostgreSQL 17 Schema with Row-Level Security (RLS)
-- Follows AWS Agent Toolkit `aws-amplify` skill rules:
--   * owner_id is `text not null default auth.uid()` (matching `auth."user"(id)` text type)
--   * explicit `enable row level security`, policies, and `grant` statements

create table public.shop_profiles (
  owner_id              text primary key default auth.uid() references auth."user"(id) on delete cascade,
  shop_name             text not null default 'Precision Laser & Sheet Metal GmbH',
  laser_hourly_rate_eur numeric(10, 2) not null default 115.00,
  kerf_width_mm         numeric(6, 3) not null default 0.250,
  min_gross_margin_pct  numeric(5, 2) not null default 32.00,
  updated_at            timestamptz not null default now()
);

alter table public.shop_profiles enable row level security;

create policy "shop_profiles_select_own" on public.shop_profiles for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "shop_profiles_insert_own" on public.shop_profiles for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "shop_profiles_update_own" on public.shop_profiles for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

grant select, insert, update on public.shop_profiles to authenticated;

create table public.part_quotes (
  id                    bigint generated always as identity primary key,
  owner_id              text not null default auth.uid(),
  quote_code            text not null unique,
  part_name             text not null,
  source_format         text not null check (source_format in ('DXF', 'SVG', 'STL')),
  material_code         text not null,
  quantity              integer not null check (quantity > 0),
  cut_perimeter_mm      numeric(12, 2) not null,
  pierce_count          integer not null,
  sheet_utilization_pct numeric(5, 2) not null,
  dfm_hazard_count      integer not null default 0,
  unit_price_usd        numeric(10, 2) not null,
  total_price_usd       numeric(12, 2) not null,
  gross_margin_pct      numeric(5, 2) not null,
  created_at            timestamptz not null default now()
);

create index part_quotes_owner_idx on public.part_quotes (owner_id);
create index part_quotes_code_idx on public.part_quotes (quote_code);

alter table public.part_quotes enable row level security;

create policy "part_quotes_select_own" on public.part_quotes for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "part_quotes_insert_own" on public.part_quotes for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "part_quotes_delete_own" on public.part_quotes for delete
  to authenticated using ((select auth.uid()) = owner_id);

grant select, insert, delete on public.part_quotes to authenticated;
