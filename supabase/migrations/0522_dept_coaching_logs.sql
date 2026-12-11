-- =====================================================================
-- 0522 — Coaching Log for HR and for technicians (each on its own).
--
-- The same form as the CSR and Accounting coaching logs (0356 / 0433), in
-- one new pair of tables for two departments, 'hr' and 'tech':
--   Branch/Technician → Coaching Log   and   HR → Coaching Log.
--
-- Who can coach whom, by MAIN role (extra roles are often only for access):
--   tech : Technician (Tier 1–3) < Tech Manager < Branch Manager < Senior
--          Branch Manager < Technical Assistant Director < Technical
--          Director. Each one coaches everyone below them.
--   hr   : HR < HR Manager.
--   Admin, Super Admin and IT can coach anyone in either department.
--
-- Who can see a log: the person coached, whoever wrote it, anyone above the
-- person coached in that same department, and Admin / Super Admin / IT.
-- Nobody sees another department's logs.
--
-- Also: HR no longer reads CSR's and Accounting's coaching logs (0434 /
-- 0450 let them). Nothing in those logs is changed.
--
-- Signing, locking, Deleted and History work as in 0433: the person coached
-- signs first (all five sections filled in), then whoever wrote it, then
-- it's locked. Only the writer or an Admin can edit, send or delete it.
--
-- No existing row is changed. Safe to run again. Run once in the Supabase
-- SQL Editor, after 0521.
-- =====================================================================

-- ── The ladders ──────────────────────────────────────────────────────────
-- 1 = lowest; null = not in that department. Same lists as src/lib/deptCoaching.ts.
create or replace function dept_coaching_rank(p_department text, p_role text)
returns integer language sql immutable as $$
  select case p_department
    when 'tech' then array_position(array['TECHNICIAN', 'TECHNICIAN_MANAGER', 'BRANCH_MANAGER', 'SENIOR_BRANCH_MANAGER',
                                          'TECHNICAL_ASSISTANT_DIRECTOR', 'TECHNICAL_DIRECTOR'], x.r)
    when 'hr' then array_position(array['HR', 'HR_MANAGER'], x.r)
  end
  from (select regexp_replace(upper(btrim(coalesce(p_role, ''))), '\s+', '_', 'g') as r) x;
$$;

-- The signed-in person is Admin, Super Admin or IT (main or extra role).
create or replace function dept_coaching_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles p
    cross join unnest(array_append(coalesce(p.extra_roles, '{}'), p.role)) as r
    where p.firebase_uid = current_setting('request.jwt.claims', true)::json->>'sub'
      and regexp_replace(upper(btrim(coalesce(r, ''))), '\s+', '_', 'g') in ('ADMIN', 'SUPERADMIN', 'SUPERSUPERADMIN', 'IT')
  );
$$;

-- The signed-in person is above this employee in that department.
create or replace function dept_coaching_outranks(p_department text, p_employee uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select dept_coaching_rank(p_department, me.role) > dept_coaching_rank(p_department, e.role)
    from profiles me
    join profiles e on e.id = p_employee and e.company_id = me.company_id
    where me.id = auth_profile_id()
  ), false);
$$;

-- May the signed-in person start a coaching log for this employee?
create or replace function dept_coaching_can_coach(p_department text, p_employee uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_employee is distinct from auth_profile_id()
    and exists (
      select 1 from profiles e
      where e.id = p_employee
        and e.company_id = auth_company_id()
        and dept_coaching_rank(p_department, e.role) is not null
    )
    and (dept_coaching_is_admin() or dept_coaching_outranks(p_department, p_employee));
$$;

-- The coach side of a log: whoever wrote it, anyone above the person coached, Admins. Never the person coached.
create or replace function dept_coaching_can_oversee(p_department text, p_employee uuid, p_created_by uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth_profile_id() is not null
    and p_employee is distinct from auth_profile_id()
    and (p_created_by = auth_profile_id() or dept_coaching_is_admin() or dept_coaching_outranks(p_department, p_employee));
$$;

-- ── Tables ───────────────────────────────────────────────────────────────
create table if not exists dept_coaching_logs (
  id                    uuid primary key default gen_random_uuid(),
  company_id            uuid not null references companies(id) on delete cascade,
  department            text not null check (department in ('hr', 'tech')),
  employee_profile_id   uuid not null references profiles(id) on delete cascade,
  employee_name         text not null,
  coach_profile_id      uuid references profiles(id) on delete set null,
  coach_name            text,
  issue                 text not null default '',
  coaching_date         date not null default current_date,
  summary               text not null default '',
  employee_explanation  text not null default '',
  coaching_discussion   text not null default '',
  employee_action_plan  text not null default '',
  coach_action_plan     text not null default '',
  employee_signature    text,
  employee_signed_name  text,
  employee_signed_at    timestamptz,
  creator_signature     text,
  creator_signed_name   text,
  creator_signed_at     timestamptz,
  created_by            uuid references profiles(id) on delete set null,
  created_by_name       text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  deleted_at            timestamptz,
  deleted_by            uuid references profiles(id) on delete set null,
  deleted_by_name       text,
  sent_at               timestamptz,
  sent_by_name          text
);
create index if not exists idx_dept_coaching_logs_company on dept_coaching_logs(company_id, department, coaching_date desc);
create index if not exists idx_dept_coaching_logs_employee on dept_coaching_logs(employee_profile_id);
create index if not exists idx_dept_coaching_logs_created_by on dept_coaching_logs(created_by);

create table if not exists dept_coaching_log_events (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references companies(id) on delete cascade,
  log_id      uuid not null references dept_coaching_logs(id) on delete cascade,
  action      text not null,  -- created | edited | sent | employee_signed | creator_signed | deleted | restored
  actor_id    uuid references profiles(id) on delete set null,
  actor_name  text,
  created_at  timestamptz not null default now()
);
create index if not exists idx_dept_coaching_log_events_log on dept_coaching_log_events(log_id, created_at desc);

-- ── Insert: stamp company / writer, and check who may coach whom ─────────
create or replace function dept_coaching_logs_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth_profile_id();
begin
  if not dept_coaching_can_coach(new.department, new.employee_profile_id) then
    raise exception 'You can only write a coaching log for someone below you in this department.';
  end if;
  new.company_id := auth_company_id();
  new.created_by := v_me;
  new.created_by_name := (select display_name from profiles where id = v_me);
  new.coach_profile_id := v_me;
  new.coach_name := new.created_by_name;
  new.employee_name := coalesce((select nullif(btrim(display_name), '') from profiles where id = new.employee_profile_id), new.employee_name);
  new.employee_explanation := '';
  new.employee_action_plan := '';
  new.employee_signature := null; new.employee_signed_name := null; new.employee_signed_at := null;
  new.creator_signature := null; new.creator_signed_name := null; new.creator_signed_at := null;
  new.deleted_at := null; new.deleted_by := null; new.deleted_by_name := null;
  new.sent_at := null; new.sent_by_name := null;
  new.created_at := now();
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_dept_coaching_logs_before_insert on dept_coaching_logs;
create trigger trg_dept_coaching_logs_before_insert
  before insert on dept_coaching_logs
  for each row execute function dept_coaching_logs_before_insert();

-- ── Update: who may change what, the signing order and the lock (0433's) ──
create or replace function dept_coaching_logs_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth_profile_id();
  v_name text := (select display_name from profiles where id = v_me);
  v_target boolean := (v_me is not null and v_me = old.employee_profile_id);
  -- Editing is the writer's (and Admins'): people above can read, not change.
  v_writer boolean := (v_me is not null and not v_target and (v_me = old.created_by or dept_coaching_is_admin()));
  v_header_changed boolean;
  v_coach_changed boolean;
  v_employee_changed boolean;
begin
  -- Fixed for the life of the row.
  new.id := old.id;
  new.company_id := old.company_id;
  new.department := old.department;
  new.employee_profile_id := old.employee_profile_id;
  new.employee_name := old.employee_name;
  new.coach_profile_id := old.coach_profile_id;
  new.coach_name := old.coach_name;
  new.created_by := old.created_by;
  new.created_by_name := old.created_by_name;
  new.created_at := old.created_at;

  -- Delete / restore. Nothing else may change in the same save.
  if new.deleted_at is distinct from old.deleted_at then
    if not v_writer then
      raise exception 'You can''t delete or restore this coaching log.';
    end if;
    if new.deleted_at is not null then
      new.deleted_at := now(); new.deleted_by := v_me; new.deleted_by_name := v_name;
    else
      new.deleted_by := null; new.deleted_by_name := null;
    end if;
    new.issue := old.issue; new.coaching_date := old.coaching_date;
    new.summary := old.summary; new.employee_explanation := old.employee_explanation; new.coaching_discussion := old.coaching_discussion;
    new.employee_action_plan := old.employee_action_plan; new.coach_action_plan := old.coach_action_plan;
    new.employee_signature := old.employee_signature; new.employee_signed_name := old.employee_signed_name; new.employee_signed_at := old.employee_signed_at;
    new.creator_signature := old.creator_signature; new.creator_signed_name := old.creator_signed_name; new.creator_signed_at := old.creator_signed_at;
    new.sent_at := old.sent_at; new.sent_by_name := old.sent_by_name;
    new.updated_at := old.updated_at;
    return new;
  end if;
  new.deleted_by := old.deleted_by;
  new.deleted_by_name := old.deleted_by_name;
  if old.deleted_at is not null then
    raise exception 'This coaching log is deleted. Restore it first.';
  end if;

  if old.employee_signed_at is not null and old.creator_signed_at is not null then
    raise exception 'This coaching log is signed by both and locked.';
  end if;

  -- "Sent": stamped by the server, coach side only, never cleared.
  if new.sent_at is distinct from old.sent_at and new.sent_at is not null and v_writer then
    new.sent_at := now();
    new.sent_by_name := v_name;
  else
    new.sent_at := old.sent_at;
    new.sent_by_name := old.sent_by_name;
  end if;

  v_header_changed := (new.issue, new.coaching_date) is distinct from (old.issue, old.coaching_date);
  v_coach_changed := (new.summary, new.coaching_discussion, new.coach_action_plan)
    is distinct from (old.summary, old.coaching_discussion, old.coach_action_plan);
  v_employee_changed := (new.employee_explanation, new.employee_action_plan)
    is distinct from (old.employee_explanation, old.employee_action_plan);

  if old.employee_signed_at is not null and (v_header_changed or v_coach_changed or v_employee_changed) then
    raise exception 'The person being coached has already signed, so the log can''t be edited anymore.';
  end if;
  if (v_header_changed or v_coach_changed) and not v_writer then
    raise exception 'Only the coach who wrote this log can edit the header and sections I, III and V.';
  end if;
  if v_employee_changed and not v_target then
    raise exception 'Only the person being coached can write sections II and IV.';
  end if;

  -- 1st signature: the person being coached, once every section is filled in.
  if (new.employee_signature, new.employee_signed_name, new.employee_signed_at) is distinct from (old.employee_signature, old.employee_signed_name, old.employee_signed_at) then
    if old.employee_signed_at is not null then
      raise exception 'This signature can''t be changed.';
    end if;
    if not v_target then
      raise exception 'Only the person being coached can sign first.';
    end if;
    if coalesce(new.employee_signature, '') = '' then
      raise exception 'A signature is required.';
    end if;
    if btrim(new.summary) = '' or btrim(new.employee_explanation) = '' or btrim(new.coaching_discussion) = ''
       or btrim(new.employee_action_plan) = '' or btrim(new.coach_action_plan) = '' then
      raise exception 'All five sections must be filled in before signing.';
    end if;
    new.employee_signed_at := now();
    new.employee_signed_name := coalesce(nullif(btrim(new.employee_signed_name), ''), v_name);
  end if;

  -- 2nd signature: whoever wrote the log, after the person being coached.
  if (new.creator_signature, new.creator_signed_name, new.creator_signed_at) is distinct from (old.creator_signature, old.creator_signed_name, old.creator_signed_at) then
    if old.creator_signed_at is not null then
      raise exception 'This signature can''t be changed.';
    end if;
    if v_me is null or v_me is distinct from old.created_by then
      raise exception 'Only the person who wrote this coaching log can sign second.';
    end if;
    if old.employee_signed_at is null then
      raise exception 'The person being coached signs first.';
    end if;
    if coalesce(new.creator_signature, '') = '' then
      raise exception 'A signature is required.';
    end if;
    new.creator_signed_at := now();
    new.creator_signed_name := coalesce(nullif(btrim(new.creator_signed_name), ''), v_name);
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_dept_coaching_logs_before_update on dept_coaching_logs;
create trigger trg_dept_coaching_logs_before_update
  before update on dept_coaching_logs
  for each row execute function dept_coaching_logs_before_update();

-- ── History ──────────────────────────────────────────────────────────────
create or replace function dept_coaching_logs_after_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth_profile_id();
  v_action text;
begin
  if tg_op = 'INSERT' then
    v_action := 'created';
  elsif new.deleted_at is not null and old.deleted_at is null then
    v_action := 'deleted';
  elsif new.deleted_at is null and old.deleted_at is not null then
    v_action := 'restored';
  elsif new.sent_at is distinct from old.sent_at and new.sent_at is not null then
    v_action := 'sent';
  elsif new.creator_signed_at is not null and old.creator_signed_at is null then
    v_action := 'creator_signed';
  elsif new.employee_signed_at is not null and old.employee_signed_at is null then
    v_action := 'employee_signed';
  else
    v_action := 'edited';
  end if;
  insert into dept_coaching_log_events (company_id, log_id, action, actor_id, actor_name)
  values (new.company_id, new.id, v_action, v_me, (select display_name from profiles where id = v_me));
  return null;
end;
$$;

drop trigger if exists trg_dept_coaching_logs_after_write on dept_coaching_logs;
create trigger trg_dept_coaching_logs_after_write
  after insert or update on dept_coaching_logs
  for each row execute function dept_coaching_logs_after_write();

-- ── Who can read and write (RLS) ─────────────────────────────────────────
alter table dept_coaching_logs enable row level security;
alter table dept_coaching_log_events enable row level security;

drop policy if exists dept_coaching_logs_select on dept_coaching_logs;
create policy dept_coaching_logs_select on dept_coaching_logs
  for select using (
    company_id = auth_company_id()
    and (
      -- Their own (not one that was deleted).
      (employee_profile_id = auth_profile_id() and deleted_at is null)
      or dept_coaching_can_oversee(department, employee_profile_id, created_by)
    )
  );

drop policy if exists dept_coaching_logs_insert on dept_coaching_logs;
create policy dept_coaching_logs_insert on dept_coaching_logs
  for insert with check (company_id = auth_company_id() and dept_coaching_can_coach(department, employee_profile_id));

drop policy if exists dept_coaching_logs_update on dept_coaching_logs;
create policy dept_coaching_logs_update on dept_coaching_logs
  for update using (
    company_id = auth_company_id()
    and (employee_profile_id = auth_profile_id() or created_by = auth_profile_id() or dept_coaching_is_admin())
  )
  with check (company_id = auth_company_id());

-- No delete policy: rows are only ever soft-deleted (deleted_at).

drop policy if exists dept_coaching_log_events_select on dept_coaching_log_events;
create policy dept_coaching_log_events_select on dept_coaching_log_events
  for select using (
    company_id = auth_company_id()
    and exists (
      select 1 from dept_coaching_logs l
      where l.id = log_id
        and dept_coaching_can_oversee(l.department, l.employee_profile_id, l.created_by)
    )
  );

-- ── HR no longer reads CSR's and Accounting's coaching logs (0450's, minus HR / HR_MANAGER) ──
create or replace function csr_coaching_can_read_all()
returns boolean language sql stable security definer set search_path = public as $$
  select csr_coaching_caller_has_role(array['ADMIN', 'SUPERADMIN', 'IT', 'CSR_MANAGER', 'CSR_TEAM_LEADER', 'SENIOR_MANAGER']);
$$;

create or replace function csr_coaching_is_full_reader()
returns boolean language sql stable security definer set search_path = public as $$
  select csr_coaching_caller_has_role(array['ADMIN', 'SUPERADMIN', 'IT', 'CSR_MANAGER', 'SENIOR_MANAGER']);
$$;

create or replace function accounting_coaching_can_read_all()
returns boolean language sql stable security definer set search_path = public as $$
  select accounting_coaching_caller_has_role(array['ADMIN', 'SUPERADMIN', 'IT', 'SUPERSUPERADMIN', 'SENIOR_MANAGER']);
$$;

notify pgrst, 'reload schema';
