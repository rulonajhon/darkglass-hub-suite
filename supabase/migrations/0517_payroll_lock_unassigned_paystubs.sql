-- =====================================================================
-- 0517 — Payroll Locks: unassigned paystubs in an employee-limited reopen.
--
-- A bulk paystub upload saves a page it can't match to a name as
-- "unassigned" (employee_files.profile_id is empty) so it can be assigned
-- by hand. 0485's lock check only lets a change through a reopen limited to
-- certain employees when the change's employee is on that list — a paystub
-- with no employee never is, so uploading it (and then assigning it) was
-- refused even with Paystubs reopened for that editor.
--
-- Now a paystub with no employee yet gets through when Paystubs is reopened
-- for the signed-in editor. Assigning it still needs the employee it's
-- assigned to to be on the list (the trigger checks the new row too).
-- Nothing else changes.
--
-- Safe to run again. Run once in the Supabase SQL Editor, after 0485.
-- =====================================================================

create or replace function payroll_lock_blocking(p_company uuid, p_start date, p_end date, p_area text, p_employee uuid)
returns payroll_period_locks language sql stable security definer set search_path = public as $$
  select l.* from payroll_period_locks l
  where l.company_id = p_company
    and l.period_start <= p_end and l.period_end >= p_start
    and l.lock_at <= now()
    and not (
      l.reopened_until is not null and l.reopened_until > now()
      and (l.reopen_areas is null or coalesce(p_area = any(l.reopen_areas), false))
      and (l.reopen_editors is null or coalesce(auth_profile_id() = any(l.reopen_editors), false))
      and (
        l.reopen_employees is null
        or coalesce(p_employee = any(l.reopen_employees), false)
        -- An unassigned paystub (no employee yet) in a Paystubs reopen.
        or (p_area = 'paystubs' and p_employee is null)
      )
    )
  order by l.period_start
  limit 1;
$$;

notify pgrst, 'reload schema';
