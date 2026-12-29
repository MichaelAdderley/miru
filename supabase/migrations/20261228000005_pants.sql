-- Pants: the shirt can be tucked in. It's part of what someone wears, and of a saved outfit.

alter table public.profiles add column tucked boolean not null default false;
alter table public.outfits add column tucked boolean not null default false;
grant update (tucked) on public.profiles to authenticated;
grant insert (tucked) on public.outfits to authenticated;
