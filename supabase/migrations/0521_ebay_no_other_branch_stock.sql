-- =====================================================================
-- 0521 — A listing or sale never uses another branch's stock.
--
-- (0509 in Angelo's repo; renumbered here past 0509_attendance_alert_reviews.)
--
-- Run AFTER 0506 / 0520. Safe to rerun.
--
-- Before: when a branch had no Truck Stock row for a part, its listing /
-- sale used the part's one EBAY row at another branch (0480 fallback).
-- E.g. Atlanta lists WB49X45009 but has no WB49X45009 row, so the listed
-- unit counted against Knoxville's EBAY row, and an Atlanta sale took a
-- unit off Knoxville.
--
-- Now a listing / sale only matches rows at its own branch:
--   1. ebay_truck_stock_row: own branch same part #, then own branch
--      "part # + description" ("5304531011 HEATER"). Nothing else.
--   2. ebay_listed_units_for_row: only listings at the row's own branch.
--   3. ebay_sync_part_rows: no longer re-checks another branch's EBAY row.
--   4. Catch-up: rows with Listed listings and every automatic EBAY row are
--      re-checked once (a row that was EBAY only because of another
--      branch's listing goes back to IN STOCK). Statuses set by hand and
--      quantities are not changed.
-- A listing at a branch with no row now shows on Truck Stock as
-- "+N listed with no stock row"; fix it by correcting the listing's branch.
-- The last SELECT shows the result in the Results grid.
-- =====================================================================

set lock_timeout = '5s';

-- ---------- 1. The row a sale / listing is for: own branch only ----------
create or replace function ebay_truck_stock_row(p_company uuid, p_branch text, p_part text)
returns uuid language plpgsql stable set search_path = public as $$
declare
  v_row uuid;
begin
  -- 1. Own branch, same part #.
  select t.id into v_row from truck_stock t
  where t.company_id = p_company
    and chain_norm_branch(t.branch) = chain_norm_branch(p_branch)
    and ebay_part_key(t.part_no) = ebay_part_key(p_part)
  order by (t.quantity > 0) desc, case t.status when 'ebay' then 0 when 'in_stock' then 1 else 2 end, t.quantity desc, t.created_at, t.id
  limit 1;
  if v_row is not null then
    return v_row;
  end if;

  -- 2. Own branch, the part # with a description after it ("5304531011 HEATER").
  select t.id into v_row from truck_stock t
  where t.company_id = p_company
    and chain_norm_branch(t.branch) = chain_norm_branch(p_branch)
    and ebay_part_first(t.part_no) = ebay_part_key(p_part)
  order by (t.quantity > 0) desc, case t.status when 'ebay' then 0 when 'in_stock' then 1 else 2 end, t.quantity desc, t.created_at, t.id
  limit 1;

  -- No row at this branch: null (never another branch's row).
  return v_row;
end;
$$;

-- ---------- 2. This row's share of its part's Listed units (own branch only) ----------
create or replace function ebay_listed_units_for_row(p_row uuid)
returns integer language plpgsql stable set search_path = public as $$
declare
  t        truck_stock;
  v_branch text;
  k_exact  text;
  k_first  text;
  g        record;
  v_exact  boolean;
  v_before integer;
  v_share  integer := 0;
begin
  select * into t from truck_stock where id = p_row;
  if not found or t.quantity <= 0 then
    return 0;
  end if;
  v_branch := chain_norm_branch(t.branch);
  k_exact  := ebay_part_key(t.part_no);
  k_first  := ebay_part_first(t.part_no);

  -- Listings at this row's branch, per listing part #.
  for g in
    select el.part_key as k, sum(greatest(coalesce(el.quantity, 0), 0))::integer as units
    from ebay_listings el
    where el.company_id = t.company_id
      and el.status = 'Listed'
      and el.part_key in (k_exact, k_first)
      and chain_norm_branch(el.branch) = v_branch
    group by el.part_key
  loop
    -- Which rows that part # fills: the exact part # rows if the branch has any, else the "part # + description" rows.
    v_exact := exists (
      select 1 from truck_stock x
      where x.company_id = t.company_id and chain_norm_branch(x.branch) = v_branch and ebay_part_key(x.part_no) = g.k
    );
    if (v_exact and k_exact is distinct from g.k) or (not v_exact and k_first is distinct from g.k) then
      continue;
    end if;
    -- Units the rows ahead of this one take first (same order as ebay_truck_stock_row).
    with c as (
      select x.id, greatest(x.quantity, 0) as q,
             row_number() over (order by (x.quantity > 0) desc, case x.status when 'ebay' then 0 when 'in_stock' then 1 else 2 end, x.quantity desc, x.created_at, x.id) as rn
      from truck_stock x
      where x.company_id = t.company_id
        and chain_norm_branch(x.branch) = v_branch
        and (case when v_exact then ebay_part_key(x.part_no) else ebay_part_first(x.part_no) end) = g.k
    )
    select coalesce(sum(q) filter (where rn < (select rn from c where id = t.id)), 0)::integer into v_before from c;
    v_share := v_share + least(t.quantity, greatest(g.units - v_before, 0));
  end loop;

  return least(v_share, t.quantity);
end;
$$;

-- ---------- 3. Re-check every row of a part at a branch (that branch only) ----------
create or replace function ebay_sync_part_rows(p_company uuid, p_branch text, p_part text)
returns void language plpgsql set search_path = public as $$
declare
  k_exact text := ebay_part_key(p_part);
  k_first text := ebay_part_first(p_part);
  r record;
begin
  if p_company is null or k_exact is null then
    return;
  end if;
  for r in
    select x.id from truck_stock x
    where x.company_id = p_company
      and chain_norm_branch(x.branch) = chain_norm_branch(p_branch)
      and (ebay_part_key(x.part_no) in (k_exact, k_first) or ebay_part_first(x.part_no) in (k_exact, k_first))
  loop
    perform ebay_sync_row_status(r.id);
  end loop;
end;
$$;

notify pgrst, 'reload schema';

-- ---------- 4. Catch up ----------
do $$
declare
  r record;
begin
  for r in
    select distinct x.id
    from ebay_listings el
    join truck_stock x
      on x.company_id = el.company_id
     and chain_norm_branch(x.branch) = chain_norm_branch(el.branch)
     and ebay_part_key(x.part_no) = el.part_key
    where el.status = 'Listed'
    union
    select x.id
    from ebay_listings el
    join truck_stock x
      on x.company_id = el.company_id
     and chain_norm_branch(x.branch) = chain_norm_branch(el.branch)
     and ebay_part_first(x.part_no) = el.part_key
    where el.status = 'Listed'
    union
    select x.id from truck_stock x where x.status_auto_ebay
  loop
    perform ebay_sync_row_status(r.id);
  end loop;
end;
$$;

reset lock_timeout;

-- Result (Results grid): EBAY (automatic) rows now, and Listed listings whose branch has no row for the part
-- (these show on Truck Stock as "listed with no stock row" — check the listing's branch).
select
  (select count(*) from truck_stock where status = 'ebay' and status_auto_ebay) as ebay_automatic_rows,
  (select count(*)
     from ebay_listings el
    where el.status = 'Listed'
      and el.part_key is not null
      and ebay_truck_stock_row(el.company_id, el.branch, el.part_no) is null) as listed_with_no_row_at_branch;
