-- =====================================================================
-- 0518 — Payroll Locks: a separate cutoff for each payroll.
--
-- Each pay period now has up to three locks instead of one:
--   * 'ph'        — PH Payroll: everyone assigned to the Philippines branch.
--   * 'us_office' — US Office Payroll: everyone else who isn't a technician.
--   * 'tech'      — Technician Payroll: US technician-tier main roles
--                   (Technician, Tech Manager, Technical Director / Assistant
--                   Director, Branch / Senior Branch Manager — the same roles
--                   paid as technicians, roleLabels.ts TECHNICIAN_PAY_ROLES).
-- Each one is set, moved, reopened, extended and removed on its own, so
-- Technician Payroll can lock (or reopen) without touching PH or US Office.
--
-- A change for an employee is checked against their payroll's lock only.
-- A change with no employee (an unassigned paystub) is checked against all
-- three, as before (0517's Paystubs reopen still lets it through).
--
-- Existing locks: each one becomes three — the same cutoff and the same
-- running reopen for PH, US Office and Technician — so nothing unlocks or
-- locks by running this. Older History rows show as "All payrolls".
--
-- Includes 0517 (unassigned paystubs in a Paystubs reopen).
-- Run once in the Supabase SQL Editor, after 0491, together with the app
-- update (the app before it can't set a cutoff once this has run).
-- Safe to run again.
-- =====================================================================

alter table payroll_period_locks add column if not exists payroll_group text;
alter table payroll_period_lock_history add column if not exists payroll_group text;

-- One lock per period → one per payroll per period: drop 0469's
-- unique (company_id, period_start, period_end), whatever it's named.
do $$
declare
  k text;
begin
  for k in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.payroll_period_locks'::regclass
      and c.contype = 'u'
      and c.conname <> 'payroll_period_locks_period_group_key'
  loop
    execute format('alter table payroll_period_locks drop constraint %I', k);
  end loop;
end;
$$;

-- Split every existing lock into the three payrolls. The copies are made
-- with the stamp / footprint triggers off, so History doesn't fill with
-- "Cutoff set" rows (and the stamp doesn't overwrite who set them).
alter table payroll_period_locks disable trigger user;
insert into payroll_period_locks (company_id, period_start, period_end, lock_at, reopened_until, reopen_reason,
                                  reopen_areas, reopen_editors, reopen_employees,
                                  updated_by, updated_by_name, updated_at, payroll_group)
select l.company_id, l.period_start, l.period_end, l.lock_at, l.reopened_until, l.reopen_reason,
       l.reopen_areas, l.reopen_editors, l.reopen_employees,
       l.updated_by, l.updated_by_name, l.updated_at, g.grp
from payroll_period_locks l
cross join (values ('ph'), ('us_office')) as g(grp)
where l.payroll_group is null;
update payroll_period_locks set payroll_group = 'tech' where payroll_group is null;
alter table payroll_period_locks enable trigger user;

alter table payroll_period_locks alter column payroll_group set not null;
alter table payroll_period_locks drop constraint if exists payroll_period_locks_payroll_group_check;
alter table payroll_period_locks add constraint payroll_period_locks_payroll_group_check
  check (payroll_group in ('ph', 'us_office', 'tech'));
alter table payroll_period_locks drop constraint if exists payroll_period_locks_period_group_key;
alter table payroll_period_locks add constraint payroll_period_locks_period_group_key
  unique (company_id, period_start, period_end, payroll_group);

-- ── Which payroll an employee is on ──────────────────────────────────────
create or replace function payroll_lock_group(p_employee uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when lower(btrim(coalesce(p.assigned_branch, ''))) = 'philippines' then 'ph'
    when upper(regexp_replace(btrim(coalesce(p.role, '')), '\s+', '_', 'g')) in (
      'TECHNICIAN', 'TECHNICIAN_MANAGER', 'TECHNICAL_DIRECTOR', 'TECHNICAL_ASSISTANT_DIRECTOR',
      'BRANCH_MANAGER', 'SENIOR_BRANCH_MANAGER'
    ) then 'tech'
    else 'us_office'
  end
  from profiles p
  where p.id = p_employee;
$$;

create or replace function payroll_lock_group_label(p_group text)
returns text language sql immutable as $$
  select case p_group
    when 'ph' then 'PH Payroll'
    when 'us_office' then 'US Office Payroll'
    when 'tech' then 'Technician Payroll'
    else 'Payroll'
  end;
$$;

-- ── Stamp + history (0491's, now carrying the payroll) ───────────────────
create or replace function payroll_period_locks_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth_profile_id();
  my_name text := (select coalesce(nullif(display_name, ''), email) from profiles where id = auth_profile_id());
  act text;
  r payroll_period_locks;
begin
  if tg_op = 'DELETE' then
    r := old;
    act := 'removed';
  else
    new.company_id := coalesce(new.company_id, auth_company_id());
    new.updated_by := me;
    new.updated_by_name := coalesce(my_name, new.updated_by_name);
    new.updated_at := now();
    if new.reopened_until is null then
      new.reopen_reason := null;
      new.reopen_areas := null;
      new.reopen_editors := null;
      new.reopen_employees := null;
    end if;
    -- Empty lists mean "all": store them as null.
    if cardinality(new.reopen_areas) = 0 then new.reopen_areas := null; end if;
    if cardinality(new.reopen_editors) = 0 then new.reopen_editors := null; end if;
    if cardinality(new.reopen_employees) = 0 then new.reopen_employees := null; end if;
    r := new;
    act := case
      when tg_op = 'INSERT' then 'set'
      when new.reopened_until is not null
        and old.reopened_until is not null and old.reopened_until > now()
        and new.reopened_until > old.reopened_until
        and new.reopen_reason is not distinct from old.reopen_reason
        and new.reopen_areas is not distinct from old.reopen_areas
        and new.reopen_editors is not distinct from old.reopen_editors
        and new.reopen_employees is not distinct from old.reopen_employees
        then 'extended'
      when new.reopened_until is not null and (
        new.reopened_until is distinct from old.reopened_until
        or new.reopen_areas is distinct from old.reopen_areas
        or new.reopen_editors is distinct from old.reopen_editors
        or new.reopen_employees is distinct from old.reopen_employees
      ) then 'reopened'
      when new.reopened_until is null and old.reopened_until is not null then 'relocked'
      else 'moved'
    end;
  end if;
  insert into payroll_period_lock_history (company_id, period_start, period_end, action, lock_at, reopened_until, reason, by_profile, by_name,
                                           reopen_areas, reopen_editors, reopen_employees, payroll_group)
  values (r.company_id, r.period_start, r.period_end, act, r.lock_at, r.reopened_until, r.reopen_reason, me, my_name,
          r.reopen_areas, r.reopen_editors, r.reopen_employees, r.payroll_group);
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- ── Does a lock stop this change? ────────────────────────────────────────
-- 0485's check (+ 0517's unassigned paystubs), now only against the lock of
-- the employee's own payroll. No employee: any payroll's lock applies.
create or replace function payroll_lock_blocking(p_company uuid, p_start date, p_end date, p_area text, p_employee uuid)
returns payroll_period_locks language sql stable security definer set search_path = public as $$
  select l.* from payroll_period_locks l
  where l.company_id = p_company
    and l.period_start <= p_end and l.period_end >= p_start
    and l.lock_at <= now()
    and (p_employee is null or l.payroll_group = coalesce(payroll_lock_group(p_employee), l.payroll_group))
    and not (
      l.reopened_until is not null and l.reopened_until > now()
      and (l.reopen_areas is null or coalesce(p_area = any(l.reopen_areas), false))
      and (l.reopen_editors is null or coalesce(auth_profile_id() = any(l.reopen_editors), false))
      and (
        l.reopen_employees is null
        or coalesce(p_employee = any(l.reopen_employees), false)
        -- An unassigned paystub (no employee yet) in a Paystubs reopen (0517).
        or (p_area = 'paystubs' and p_employee is null)
      )
    )
  order by l.period_start
  limit 1;
$$;

-- ── Guard (0485's), with the payroll named in the message ────────────────
create or replace function enforce_payroll_lock()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  row_list jsonb[];
  r jsonb;
  c uuid;
  s date;
  e date;
  emp uuid;
  hit payroll_period_locks;
  start_col text := tg_argv[0];
  end_col text := case when tg_nargs > 1 then tg_argv[1] else tg_argv[0] end;
  area text := case when tg_nargs > 2 then tg_argv[2] else null end;
  fallback_col text := case when tg_nargs > 3 then tg_argv[3] else null end;
  scope text;
begin
  row_list := case tg_op
    when 'INSERT' then array[to_jsonb(new)]
    when 'DELETE' then array[to_jsonb(old)]
    else array[to_jsonb(old), to_jsonb(new)]
  end;
  foreach r in array row_list loop
    s := nullif(r ->> start_col, '')::date;
    if s is null and fallback_col is not null then s := nullif(r ->> fallback_col, '')::date; end if;
    continue when s is null;
    e := case when end_col = 'open' then 'infinity'::date else coalesce(nullif(r ->> end_col, '')::date, s) end;
    emp := nullif(r ->> 'profile_id', '')::uuid;
    c := coalesce(
      nullif(r ->> 'company_id', '')::uuid,
      (select company_id from profiles where id = emp),
      auth_company_id()
    );
    continue when c is null;
    hit := payroll_lock_blocking(c, s, e, area, emp);
    if hit.id is not null then
      scope := '';
      if hit.reopened_until is not null and hit.reopened_until > now() then
        scope := ' It''s reopened only for '
          || coalesce((select string_agg(payroll_lock_area_label(a), ', ') from unnest(hit.reopen_areas) a), 'every area')
          || case when hit.reopen_editors is not null
               then ', editable by ' || (select string_agg(coalesce(nullif(display_name, ''), email), ', ') from profiles where id = any(hit.reopen_editors))
               else '' end
          || case when hit.reopen_employees is not null
               then ', for ' || (select string_agg(coalesce(nullif(display_name, ''), email), ', ') from profiles where id = any(hit.reopen_employees))
               else '' end
          || ', until ' || to_char(hit.reopened_until at time zone 'America/Chicago', 'MM/DD/YYYY HH12:MI AM') || ' CT.';
      end if;
      raise exception '% for % – % is locked (cutoff passed %).%',
        payroll_lock_group_label(hit.payroll_group),
        to_char(hit.period_start, 'MM/DD/YYYY'), to_char(hit.period_end, 'MM/DD/YYYY'),
        to_char(hit.lock_at at time zone 'America/Chicago', 'MM/DD/YYYY HH12:MI AM') || ' CT',
        case when scope = '' then ' Ask an Admin to reopen it.' else scope end
        using errcode = 'P0001', hint = 'payroll_locked';
    end if;
  end loop;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

notify pgrst, 'reload schema';
