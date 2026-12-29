-- Avatars and try-ons: a finished job now saves what it made, in the same step that marks it finished.

-- The fitted body as a short list of numbers, so each new shirt can rebuild it without fitting again.
alter table public.avatars add column shape jsonb;
-- The photo stays on the store's own server. image_path is only for photos people upload.
alter table public.garments add column image_url text, add column price text;

create or replace function public.finish_attempt(
  p_job uuid, p_attempt int, p_ok boolean, p_result jsonb default null,
  p_error text default null, p_cost_cents numeric default null, p_retry boolean default true
) returns text language plpgsql security definer set search_path = '' as $$
declare
  j public.jobs;
  g jsonb;
  garment uuid;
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
      insert into public.garments (user_id, source_url, store, title, price, color, image_url, image_path)
        values (j.user_id, g ->> 'source_url', g ->> 'store', g ->> 'title', g ->> 'price', g ->> 'color', g ->> 'image_url', g ->> 'image_path')
        returning id into garment;
      insert into public.try_ons (user_id, avatar_id, garment_id, job_id, model_path)
        values (j.user_id, (j.input ->> 'avatar_id')::uuid, garment, j.id, p_result ->> 'path');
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
