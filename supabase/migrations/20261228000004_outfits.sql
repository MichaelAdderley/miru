-- Outfits: every item has a slot and its own 3D layer. What someone wears is a list of their items.

alter table public.garments add column slot text not null default 'shirt' check (slot in ('jacket', 'shirt', 'pants', 'shoes'));
-- One layer per item, for the body in avatar_id. After a body change, a refit replaces it.
alter table public.try_ons add constraint one_layer_per_item unique (garment_id);

-- Lists of garment IDs. An ID that isn't the person's own item shows nothing, because they can only read their own.
alter table public.profiles add column wearing uuid[] not null default '{}' check (cardinality(wearing) <= 4);
create table public.outfits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  garments uuid[] not null check (cardinality(garments) between 1 and 4),
  created_at timestamptz not null default now()
);
create index outfits_by_user on public.outfits (user_id, created_at desc);
alter table public.outfits enable row level security;
revoke all on public.outfits from anon, authenticated;
grant all on public.outfits to service_role;
grant select, insert (id, garments), delete on public.outfits to authenticated;
grant update (wearing) on public.profiles to authenticated;
create policy "own outfits" on public.outfits for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- The app shows progress in the right slot. The rest of a job's input stays on the server.
alter table public.jobs
  add column slot text generated always as (input #>> '{garment,slot}') stored,
  add column garment_id text generated always as (input ->> 'garment_id') stored,
  add column avatar_id text generated always as (input ->> 'avatar_id') stored;
grant select (slot, garment_id, avatar_id) on public.jobs to authenticated;

-- Refitting uses no photos and takes about a second, so it has its own, higher limit.
insert into public.job_kinds values ('refit', false, 2, interval '5 minutes', 40, 200);

create or replace function public.finish_attempt(
  p_job uuid, p_attempt int, p_ok boolean, p_result jsonb default null,
  p_error text default null, p_cost_cents numeric default null, p_retry boolean default true
) returns text language plpgsql security definer set search_path = '' as $$
declare
  j public.jobs;
  g jsonb;
  item public.garments;
begin
  -- The first reported cost wins.
  update public.spend set actual_cents = p_cost_cents
    where job_id = p_job and attempt = p_attempt and actual_cents is null and p_cost_cents is not null;

  select * into j from public.jobs where id = p_job for update;
  if not found then return 'gone'; end if;
  if j.status <> 'running' or j.attempt <> p_attempt then return 'ignored'; end if;

  if p_ok then
    if j.kind = 'avatar' then
      update public.avatars set status = 'replaced' where user_id = j.user_id and status = 'approved';
      insert into public.avatars (user_id, job_id, version, status, model_path, shape)
        select j.user_id, j.id, coalesce(max(version), 0) + 1, 'approved', p_result ->> 'path', p_result -> 'shape'
        from public.avatars where user_id = j.user_id;
    elsif j.kind = 'try_on' then
      g := j.input -> 'garment';
      insert into public.garments (user_id, slot, source_url, store, title, price, color, image_url, image_path)
        values (j.user_id, coalesce(g ->> 'slot', 'shirt'), g ->> 'source_url', g ->> 'store', g ->> 'title', g ->> 'price', g ->> 'color', g ->> 'image_url', g ->> 'image_path')
        returning * into item;
      insert into public.try_ons (user_id, avatar_id, garment_id, job_id, model_path)
        values (j.user_id, (j.input ->> 'avatar_id')::uuid, item.id, j.id, p_result ->> 'path');
      -- Put it on, in place of whatever was in that slot.
      update public.profiles p set wearing = array(
          select x.id from public.garments x where x.user_id = j.user_id and x.id = any (p.wearing) and x.slot <> item.slot
        ) || item.id
        where p.user_id = j.user_id;
    elsif j.kind = 'refit' then
      update public.try_ons set avatar_id = (j.input ->> 'avatar_id')::uuid, model_path = p_result ->> 'path'
        where garment_id = (j.input ->> 'garment_id')::uuid and user_id = j.user_id
          -- The body may have changed again meanwhile. Then a newer refit counts, not this one.
          and exists (select 1 from public.avatars a where a.id = (j.input ->> 'avatar_id')::uuid and a.status = 'approved');
    end if;
    update public.jobs set status = 'succeeded', result = p_result - 'shape', error_code = null, deadline_at = null, updated_at = now() where id = p_job;
  elsif p_retry and j.attempt < 2 then
    update public.jobs set status = 'queued', error_code = p_error, deadline_at = null, updated_at = now() where id = p_job;
    return 'queued';
  else
    update public.jobs set status = 'failed', error_code = coalesce(p_error, 'UNKNOWN'), deadline_at = null, updated_at = now() where id = p_job;
  end if;
  delete from public.spend where job_id = p_job and attempt > p_attempt; -- release the unused attempt
  return case when p_ok then 'succeeded' else 'failed' end;
end $$;
