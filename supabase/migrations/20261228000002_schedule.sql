-- Calls the job-sweep function every minute. Needs two Vault secrets, added in SETUP.md.
-- Until they exist, this does nothing.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('fit-check-sweep', '* * * * *', $$
  select net.http_post(
    url := u.decrypted_secret || '/functions/v1/job-sweep',
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', k.decrypted_secret),
    body := '{}'::jsonb
  )
  from vault.decrypted_secrets u, vault.decrypted_secrets k
  where u.name = 'project_url' and k.name = 'secret_key'
$$);
