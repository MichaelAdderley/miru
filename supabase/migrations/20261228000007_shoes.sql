-- Shoes: each pair is made twice, from its photo and as a standard shape. The person can switch when the photo version looks wrong.

-- Which one is shown. Empty for other items, and for shoes whose photo gave only the standard shape.
alter table public.garments add column made_from text check (made_from in ('photo', 'standard'));
grant update (made_from) on public.garments to authenticated;
create policy "choose own shoes' shape" on public.garments for update to authenticated
  using (user_id = (select auth.uid()) and made_from is not null) with check (user_id = (select auth.uid()) and made_from is not null);

-- As before, and the worker says which shape to start with.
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
      insert into public.garments (user_id, slot, source_url, store, title, price, color, image_url, image_path, made_from)
        values (j.user_id, coalesce(g ->> 'slot', 'shirt'), g ->> 'source_url', g ->> 'store', g ->> 'title', g ->> 'price', g ->> 'color', g ->> 'image_url', g ->> 'image_path', p_result ->> 'made_from')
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
    update public.jobs set status = 'succeeded', result = p_result - array['shape', 'made_from'], error_code = null, deadline_at = null, updated_at = now() where id = p_job;
  elsif p_retry and j.attempt < 2 then
    update public.jobs set status = 'queued', error_code = p_error, deadline_at = null, updated_at = now() where id = p_job;
    return 'queued';
  else
    update public.jobs set status = 'failed', error_code = coalesce(p_error, 'UNKNOWN'), deadline_at = null, updated_at = now() where id = p_job;
  end if;
  delete from public.spend where job_id = p_job and attempt > p_attempt; -- release the unused attempt
  return case when p_ok then 'succeeded' else 'failed' end;
end $$;
