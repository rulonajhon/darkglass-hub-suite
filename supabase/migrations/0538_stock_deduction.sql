-- =====================================================================
-- 0538 — Logistics → Stock Deduction (USAPP's "Inventory Reduction").
--
-- Marcone, Encompass and SquareTrade parts that are sitting in stock
-- (status Not Used & Stocked or Defective) with a return deadline:
-- Marcone 90 days from the invoice date, Encompass and SquareTrade 30
-- days. The page reads the parts themselves; these tables only hold what
-- the parts table has no place for:
--
--   stock_deduction_settings     the return window per distributor and the
--                                monthly goal (%). One row per company.
--                                Parts Manager / Admin change it.
--   stock_deduction_imports      each uploaded file (xlsx / csv) — which
--                                distributor, which column is which, who
--                                uploaded it. Deleting one removes its rows.
--   stock_deduction_import_rows  the parts from an uploaded file (e.g.
--                                SquareTrade's parts list). They stay on this
--                                report only — they are never added to a
--                                ticket's parts. No customer name or e-mail
--                                is saved, only the ticket / claim #, part,
--                                supplier, dates, tracking # and qty / price.
--                                Logistics sets each one's status (Used, Not
--                                Used & Stocked, Defective, Returned).
--   stock_deduction_decisions    Past the deadline: what to do with each
--                                part (return anyway, transfer, keep, eBay,
--                                scrap) + note, who decided and when.
--   stock_deduction_snapshots    the stock as it was at the start of each
--                                day (written by the hourly job once a day),
--                                so "This month" can compare with the start
--                                of the month. AHS keeps no status history,
--                                so there is nothing to rebuild past days
--                                from — the first snapshot is the day this
--                                runs.
--
-- New tables and a function only — no existing table or row is changed.
-- Safe to run again. Run once in the Supabase SQL Editor.
-- =====================================================================

-- Settings: Parts Manager (primary or extra role), Admin, Super Admin.
create or replace function stock_deduction_can_change_settings()
returns boolean language sql stable security definer set search_path = public as $$
  select is_admin() or is_company_superadmin() or is_superadmin() or exists (
    select 1 from profiles
    where firebase_uid = current_setting('request.jwt.claims', true)::json->>'sub'
      and (role = 'PARTS_MANAGER' or extra_roles && array['PARTS_MANAGER'])
  );
$$;

create table if not exists stock_deduction_settings (
  company_id       uuid primary key default auth_company_id() references companies(id) on delete cascade,
  marcone_days     integer not null default 90 check (marcone_days between 1 and 3650),
  encompass_days   integer not null default 30 check (encompass_days between 1 and 3650),
  squaretrade_days integer not null default 30 check (squaretrade_days between 1 and 3650),
  goal_pct         numeric(5,2) not null default 5 check (goal_pct between 0 and 100),
  updated_by       uuid references profiles(id) on delete set null,
  updated_by_name  text,
  updated_at       timestamptz not null default now()
);

create table if not exists stock_deduction_imports (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null default auth_company_id() references companies(id) on delete cascade,
  distributor      text not null check (distributor in ('Marcone', 'Encompass', 'SquareTrade')),
  file_name        text not null default '',
  -- {"part_no": "part_number", "claim": "id", ...}: which file column fed each field.
  column_map       jsonb not null default '{}'::jsonb,
  row_count        integer not null default 0,
  added_count      integer not null default 0,
  skipped_count    integer not null default 0,
  uploaded_by      uuid references profiles(id) on delete set null,
  uploaded_by_name text,
  uploaded_at      timestamptz not null default now()
);

create table if not exists stock_deduction_import_rows (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null default auth_company_id() references companies(id) on delete cascade,
  import_id      uuid not null references stock_deduction_imports(id) on delete cascade,
  distributor    text not null check (distributor in ('Marcone', 'Encompass', 'SquareTrade')),
  -- As written in the file (SquareTrade: "claim_034222094134").
  claim_no       text,
  ticket_id      uuid references tickets(id) on delete set null,
  ticket_no      text,
  part_no        text not null,
  part_desc      text,
  -- Who shipped it (SquareTrade's file: UED, RELIABLE, SUNDBERG, MARCONE).
  supplier       text,
  invoice_no     text,
  order_date     date,
  ship_date      date,
  -- From the file when it has one; otherwise the page adds the window to the order / ship date.
  due_date       date,
  tracking_no    text,
  qty            numeric(12,2) not null default 1,
  price          numeric(12,2),
  core_charged   text,
  status         text not null default 'not_checked'
                 check (status in ('not_checked', 'used', 'not_used_stocked', 'defective', 'returned')),
  status_by_name text,
  status_at      timestamptz,
  -- distributor | claim/ticket | part # | tracking/invoice | order/ship date — a re-upload skips rows already saved.
  dedupe_key     text not null,
  created_at     timestamptz not null default now(),
  unique (company_id, dedupe_key)
);

create index if not exists idx_stock_deduction_import_rows_import on stock_deduction_import_rows (import_id);
create index if not exists idx_stock_deduction_import_rows_ticket on stock_deduction_import_rows (ticket_id);

create table if not exists stock_deduction_decisions (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null default auth_company_id() references companies(id) on delete cascade,
  -- "part:<parts.id>" or "import:<stock_deduction_import_rows.id>".
  item_key        text not null,
  part_id         uuid references parts(id) on delete cascade,
  import_row_id   uuid references stock_deduction_import_rows(id) on delete cascade,
  decision        text not null default '',
  note            text not null default '',
  decided_by      uuid references profiles(id) on delete set null,
  decided_by_name text,
  decided_at      timestamptz not null default now(),
  unique (company_id, item_key)
);

create table if not exists stock_deduction_snapshots (
  company_id  uuid not null references companies(id) on delete cascade,
  snap_date   date not null,
  item_key    text not null,
  distributor text not null,
  location    text not null default '',
  part_no     text not null default '',
  status      text not null default '',
  qty         numeric(12,2) not null default 0,
  amount      numeric(12,2) not null default 0,
  taken_at    timestamptz not null default now(),
  primary key (company_id, snap_date, item_key)
);

alter table stock_deduction_settings enable row level security;
alter table stock_deduction_imports enable row level security;
alter table stock_deduction_import_rows enable row level security;
alter table stock_deduction_decisions enable row level security;
alter table stock_deduction_snapshots enable row level security;

-- Everyone in the company reads, like the parts themselves (Logistics pages have no role gate of their own).
drop policy if exists stock_deduction_settings_select on stock_deduction_settings;
create policy stock_deduction_settings_select on stock_deduction_settings
  for select using (company_id = auth_company_id());
drop policy if exists stock_deduction_settings_insert on stock_deduction_settings;
create policy stock_deduction_settings_insert on stock_deduction_settings
  for insert with check (company_id = auth_company_id() and stock_deduction_can_change_settings());
drop policy if exists stock_deduction_settings_update on stock_deduction_settings;
create policy stock_deduction_settings_update on stock_deduction_settings
  for update using (company_id = auth_company_id() and stock_deduction_can_change_settings())
  with check (company_id = auth_company_id());

drop policy if exists stock_deduction_imports_select on stock_deduction_imports;
create policy stock_deduction_imports_select on stock_deduction_imports
  for select using (company_id = auth_company_id());
drop policy if exists stock_deduction_imports_insert on stock_deduction_imports;
create policy stock_deduction_imports_insert on stock_deduction_imports
  for insert with check (company_id = auth_company_id());
drop policy if exists stock_deduction_imports_delete on stock_deduction_imports;
create policy stock_deduction_imports_delete on stock_deduction_imports
  for delete using (company_id = auth_company_id());

drop policy if exists stock_deduction_import_rows_select on stock_deduction_import_rows;
create policy stock_deduction_import_rows_select on stock_deduction_import_rows
  for select using (company_id = auth_company_id());
drop policy if exists stock_deduction_import_rows_insert on stock_deduction_import_rows;
create policy stock_deduction_import_rows_insert on stock_deduction_import_rows
  for insert with check (company_id = auth_company_id());
drop policy if exists stock_deduction_import_rows_update on stock_deduction_import_rows;
create policy stock_deduction_import_rows_update on stock_deduction_import_rows
  for update using (company_id = auth_company_id()) with check (company_id = auth_company_id());

drop policy if exists stock_deduction_decisions_select on stock_deduction_decisions;
create policy stock_deduction_decisions_select on stock_deduction_decisions
  for select using (company_id = auth_company_id());
drop policy if exists stock_deduction_decisions_insert on stock_deduction_decisions;
create policy stock_deduction_decisions_insert on stock_deduction_decisions
  for insert with check (company_id = auth_company_id());
drop policy if exists stock_deduction_decisions_update on stock_deduction_decisions;
create policy stock_deduction_decisions_update on stock_deduction_decisions
  for update using (company_id = auth_company_id()) with check (company_id = auth_company_id());

-- Snapshots: read only; the hourly job writes them with the service key.
drop policy if exists stock_deduction_snapshots_select on stock_deduction_snapshots;
create policy stock_deduction_snapshots_select on stock_deduction_snapshots
  for select using (company_id = auth_company_id());

-- Check:
-- select count(*) from stock_deduction_settings;
-- select count(*) from stock_deduction_snapshots;
