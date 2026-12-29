-- Jackets: worn open or closed. It's part of what someone wears, and of a saved outfit.

alter table public.profiles add column jacket_open boolean not null default false;
alter table public.outfits add column jacket_open boolean not null default false;
grant update (jacket_open) on public.profiles to authenticated;
grant insert (jacket_open) on public.outfits to authenticated;
