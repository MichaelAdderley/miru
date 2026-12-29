-- Fit Check foundation: tables, access rules, private storage and the job system.
-- The app may only read its own rows. Everything that costs money goes through server-only functions.

alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

-- People -------------------------------------------------------------------

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  units text not null default 'imperial' check (units in ('imperial', 'metric')),
  consented_at timestamptz,
  created_at timestamptz not null default now()
);

create function public.create_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id) values (new.id);
  return new;
end $$;

create trigger create_profile after insert on auth.users
  for each row execute function public.create_profile();

-- Always centimetres and kilograms.
create table public.measurements (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  height_cm numeric(5, 1) not null check (height_cm between 135 and 215),
  weight_kg numeric(5, 1) not null check (weight_kg between 35 and 200),
  chest_cm numeric(5, 1) not null check (chest_cm between 65 and 170),
  waist_cm numeric(5, 1) not null check (waist_cm between 50 and 170),
  hips_cm numeric(5, 1) not null check (hips_cm between 65 and 170),
  updated_at timestamptz not null default now()
);

-- Jobs ---------------------------------------------------------------------

create table public.job_kinds (
  kind text primary key,
  enabled boolean not null,
  reserve_cents numeric(8, 2) not null check (reserve_cents > 0), -- most one attempt can cost
  timeout interval not null,
  daily_limit int not null,
  monthly_limit int not null
);
insert into public.job_kinds values
  ('test', true, 1, interval '3 minutes', 20, 100),
  ('avatar', false, 25, interval '10 minutes', 5, 10),
  ('try_on', false, 25, interval '10 minutes', 5, 25);

create table public.settings (
  only_row boolean primary key default true check (only_row),
  monthly_cap_cents numeric(8, 2) not null default 4500
);
insert into public.settings default values;

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null references public.job_kinds (kind),
  request_key uuid not null, -- made by the app, so asking twice gives the same job
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed')),
  attempt int not null default 0 check (attempt between 0 and 2),
  input jsonb not null default '{}',
  result jsonb,
  error_code text,
  deadline_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, request_key)
);
create index jobs_by_user on public.jobs (user_id, created_at desc);
create index jobs_unfinished on public.jobs (status, deadline_at) where status in ('queued', 'running');

-- What we may owe Modal. No link to the person, so deleting an account cannot reset the monthly cap.
create table public.spend (
  job_id uuid not null,
  attempt int not null,
  reserved_cents numeric(8, 2) not null,
  actual_cents numeric(8, 2) check (actual_cents >= 0),
  created_at timestamptz not null default now(),
  primary key (job_id, attempt)
);
create index spend_by_month on public.spend (created_at);

-- Results ------------------------------------------------------------------

create table public.captures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  delete_after timestamptz not null default now() + interval '7 days'
);

create table public.avatars (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid references public.jobs (id) on delete set null,
  version int not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'replaced')),
  model_path text not null,
  created_at timestamptz not null default now(),
  unique (user_id, version),
  unique (id, user_id)
);
create unique index one_approved_avatar on public.avatars (user_id) where status = 'approved';

create table public.garments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source_url text,
  store text,
  title text,
  color text,
  image_path text,
  size_chart jsonb,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.try_ons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  avatar_id uuid not null,
  garment_id uuid not null,
  job_id uuid references public.jobs (id) on delete set null,
  model_path text,
  suggested_size text,
  created_at timestamptz not null default now(),
  -- An avatar or garment can only be used by the person it belongs to.
  foreign key (avatar_id, user_id) references public.avatars (id, user_id) on delete cascade,
  foreign key (garment_id, user_id) references public.garments (id, user_id) on delete cascade
);
create index try_ons_by_user on public.try_ons (user_id, created_at desc);

-- Error reports: no message text beyond a cleaned summary, kept for 30 days.
create table public.app_errors (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete cascade,
  summary text not null,
  stack text,
  app_version text,
  created_at timestamptz not null default now()
);

-- Access rules -------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.measurements enable row level security;
alter table public.job_kinds enable row level security;
alter table public.settings enable row level security;
alter table public.jobs enable row level security;
alter table public.spend enable row level security;
alter table public.captures enable row level security;
alter table public.avatars enable row level security;
alter table public.garments enable row level security;
alter table public.try_ons enable row level security;
alter table public.app_errors enable row level security;

-- Clear whatever the platform granted by default, then allow only what the app needs.
revoke all on all tables in schema public from anon, authenticated;
grant all on all tables in schema public to service_role;
grant usage on all sequences in schema public to service_role;

grant select, update (units, consented_at) on public.profiles to authenticated;
grant select, insert, update, delete on public.measurements to authenticated;
grant select (id, user_id, kind, request_key, status, attempt, result, error_code, created_at, updated_at) on public.jobs to authenticated;
grant select on public.captures, public.avatars, public.garments, public.try_ons to authenticated;

create policy "own profile" on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy "edit own profile" on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own measurements" on public.measurements for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own jobs" on public.jobs for select to authenticated using (user_id = (select auth.uid()));
create policy "own captures" on public.captures for select to authenticated using (user_id = (select auth.uid()));
create policy "own avatars" on public.avatars for select to authenticated using (user_id = (select auth.uid()));
create policy "own garments" on public.garments for select to authenticated using (user_id = (select auth.uid()));
create policy "own try-ons" on public.try_ons for select to authenticated using (user_id = (select auth.uid()));

-- Private storage: every path starts with the owner's user ID -----------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('captures', 'captures', false, 15728640, array['image/jpeg']),
  ('garments', 'garments', false, 15728640, array['image/jpeg', 'image/png']),
  ('models', 'models', false, 15728640, array['model/gltf-binary', 'text/plain']);

create policy "read own files" on storage.objects for select to authenticated
  using (bucket_id in ('captures', 'garments', 'models') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "upload own photos" on storage.objects for insert to authenticated
  with check (bucket_id in ('captures', 'garments') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "delete own photos" on storage.objects for delete to authenticated
  using (bucket_id in ('captures', 'garments') and (storage.foldername(name))[1] = (select auth.uid())::text);

create function public.user_files(p_user uuid) returns table (bucket text, path text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o
  where o.bucket_id in ('captures', 'garments', 'models') and (storage.foldername(o.name))[1] = p_user::text
  limit 1000
$$;

-- Job functions: server only -------------------------------------------------

-- Checks the limits and reserves the cost of both attempts, all in one step.
create function public.create_job(p_user uuid, p_kind text, p_key uuid, p_input jsonb default '{}')
returns public.jobs language plpgsql security definer set search_path = '' as $$
declare
  k public.job_kinds;
  j public.jobs;
  today int;
  this_month int;
  committed numeric;
begin
  -- One request at a time, so two cannot both take the last place.
  perform pg_advisory_xact_lock(hashtext('fit-check:budget'));

  select * into j from public.jobs where user_id = p_user and request_key = p_key;
  if found then return j; end if;

  select * into k from public.job_kinds where kind = p_kind;
  if not found or not k.enabled then raise exception 'KIND_UNAVAILABLE' using errcode = 'P0001'; end if;

  -- Failed jobs do not use up someone's allowance, but their cost still counts below.
  select count(*) filter (where created_at > now() - interval '24 hours'),
         count(*) filter (where created_at >= date_trunc('month', now()))
    into today, this_month
    from public.jobs
    where user_id = p_user and kind = p_kind and status <> 'failed';
  if today >= k.daily_limit then raise exception 'DAILY_LIMIT' using errcode = 'P0001'; end if;
  if this_month >= k.monthly_limit then raise exception 'MONTHLY_LIMIT' using errcode = 'P0001'; end if;

  select coalesce(sum(coalesce(actual_cents, reserved_cents)), 0) into committed
    from public.spend where created_at >= date_trunc('month', now());
  if committed + 2 * k.reserve_cents > (select monthly_cap_cents from public.settings) then
    raise exception 'BUDGET_REACHED' using errcode = 'P0001';
  end if;

  insert into public.jobs (user_id, kind, request_key, input) values (p_user, p_kind, p_key, p_input) returning * into j;
  insert into public.spend (job_id, attempt, reserved_cents) values (j.id, 1, k.reserve_cents), (j.id, 2, k.reserve_cents);
  return j;
end $$;

-- Hands a waiting job to exactly one caller. Returns nothing if someone else already has it.
create function public.begin_attempt(p_job uuid) returns setof public.jobs
language sql security definer set search_path = '' as $$
  update public.jobs j
    set status = 'running', attempt = j.attempt + 1, updated_at = now(), deadline_at = now() + k.timeout
    from public.job_kinds k
    where j.id = p_job and j.status = 'queued' and j.attempt < 2 and k.kind = j.kind
    returning j.*
$$;

-- Records how an attempt ended. Safe to call twice, late, or for a deleted account.
create function public.finish_attempt(
  p_job uuid, p_attempt int, p_ok boolean, p_result jsonb default null,
  p_error text default null, p_cost_cents numeric default null, p_retry boolean default true
) returns text language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  -- The first reported cost wins.
  update public.spend set actual_cents = p_cost_cents
    where job_id = p_job and attempt = p_attempt and actual_cents is null and p_cost_cents is not null;

  select * into j from public.jobs where id = p_job for update;
  if not found then return 'gone'; end if;
  if j.status <> 'running' or j.attempt <> p_attempt then return 'ignored'; end if;

  if p_ok then
    update public.jobs set status = 'succeeded', result = p_result, error_code = null, deadline_at = null, updated_at = now() where id = p_job;
  elsif p_retry and j.attempt < 2 then
    update public.jobs set status = 'queued', error_code = p_error, deadline_at = null, updated_at = now() where id = p_job;
    return 'queued';
  else
    update public.jobs set status = 'failed', error_code = coalesce(p_error, 'UNKNOWN'), deadline_at = null, updated_at = now() where id = p_job;
  end if;
  delete from public.spend where job_id = p_job and attempt > p_attempt; -- release the unused attempt
  return case when p_ok then 'succeeded' else 'failed' end;
end $$;

-- Run every minute: ends attempts that never reported back, then lists jobs that need starting.
create function public.sweep_jobs() returns setof uuid
language plpgsql security definer set search_path = '' as $$
declare late record;
begin
  for late in select id, attempt from public.jobs where status = 'running' and deadline_at < now() for update skip locked loop
    perform public.finish_attempt(late.id, late.attempt, false, null, 'TIMED_OUT');
  end loop;
  delete from public.app_errors where created_at < now() - interval '30 days';
  return query select id from public.jobs
    where status = 'queued' and (attempt > 0 or created_at < now() - interval '30 seconds')
    order by created_at limit 20;
end $$;

create function public.report_error(p_summary text, p_stack text default null, p_version text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.app_errors where user_id = auth.uid() and created_at > now() - interval '1 day') >= 50 then return; end if;
  insert into public.app_errors (user_id, summary, stack, app_version)
    values (auth.uid(), left(p_summary, 300), left(p_stack, 4000), left(p_version, 40));
end $$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
grant execute on function public.report_error to authenticated;
