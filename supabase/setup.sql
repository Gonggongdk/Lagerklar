-- Forrådskammer cloud setup for Supabase
-- Run this in Supabase: SQL Editor -> New query -> Run

create extension if not exists pgcrypto;

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Mit hjem',
  invite_code text unique not null default substr(replace(gen_random_uuid()::text, '-', ''), 1, 8),
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists public.inventory_items (
  id text primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.location_sets (
  household_id uuid primary key references public.households(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.shopping_items (
  id text primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.household_settings (
  household_id uuid primary key references public.households(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.inventory_items enable row level security;
alter table public.location_sets enable row level security;
alter table public.shopping_items enable row level security;
alter table public.household_settings enable row level security;

create or replace function public.is_household_member(target_household uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.household_members
    where household_id = target_household and user_id = auth.uid()
  );
$$;

drop policy if exists "Members can view households" on public.households;
drop policy if exists "Authenticated users can create households" on public.households;
drop policy if exists "Authenticated users can view households" on public.households;
drop policy if exists "Members can view members" on public.household_members;
drop policy if exists "Users can join themselves" on public.household_members;
drop policy if exists "Members can view inventory" on public.inventory_items;
drop policy if exists "Members can write inventory" on public.inventory_items;
drop policy if exists "Members can update inventory" on public.inventory_items;
drop policy if exists "Members can delete inventory" on public.inventory_items;
drop policy if exists "Members can view locations" on public.location_sets;
drop policy if exists "Members can write locations" on public.location_sets;
drop policy if exists "Members can update locations" on public.location_sets;
drop policy if exists "Members can view shopping" on public.shopping_items;
drop policy if exists "Members can write shopping" on public.shopping_items;
drop policy if exists "Members can update shopping" on public.shopping_items;
drop policy if exists "Members can delete shopping" on public.shopping_items;
drop policy if exists "Members can view household settings" on public.household_settings;
drop policy if exists "Members can write household settings" on public.household_settings;
drop policy if exists "Members can update household settings" on public.household_settings;

create policy "Members can view households"
on public.households for select
using (public.is_household_member(id));

create policy "Members can view members"
on public.household_members for select
using (public.is_household_member(household_id));

create or replace function public.create_household_for_current_user(p_name text default 'Mit hjem')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_household uuid;
begin
  if auth.uid() is null then
    raise exception 'Du skal være logget ind';
  end if;

  insert into public.households(name)
  values (coalesce(nullif(trim(p_name), ''), 'Mit hjem'))
  returning id into new_household;

  insert into public.household_members(household_id, user_id, role)
  values (new_household, auth.uid(), 'owner');

  return new_household;
end;
$$;

revoke all on function public.create_household_for_current_user(text) from public, anon;
grant execute on function public.create_household_for_current_user(text) to authenticated;

create policy "Members can view inventory"
on public.inventory_items for select
using (public.is_household_member(household_id));

create policy "Members can write inventory"
on public.inventory_items for insert
with check (public.is_household_member(household_id));

create policy "Members can update inventory"
on public.inventory_items for update
using (public.is_household_member(household_id));

create policy "Members can view locations"
ON public.location_sets for select
using (public.is_household_member(household_id));

create policy "Members can write locations"
ON public.location_sets for insert
with check (public.is_household_member(household_id));

create policy "Members can update locations"
ON public.location_sets for update
using (public.is_household_member(household_id));

create policy "Members can view shopping"
ON public.shopping_items for select
using (public.is_household_member(household_id));

create policy "Members can write shopping"
ON public.shopping_items for insert
with check (public.is_household_member(household_id));

create policy "Members can update shopping"
ON public.shopping_items for update
using (public.is_household_member(household_id));

create policy "Members can view household settings"
on public.household_settings for select
using (public.is_household_member(household_id));

create policy "Members can write household settings"
on public.household_settings for insert
with check (public.is_household_member(household_id));

create policy "Members can update household settings"
on public.household_settings for update
using (public.is_household_member(household_id))
with check (public.is_household_member(household_id));

revoke all on table
  public.households,
  public.household_members,
  public.inventory_items,
  public.location_sets,
  public.shopping_items,
  public.household_settings
from anon;

grant usage on schema public to authenticated;
grant select on table public.households, public.household_members to authenticated;
grant select, insert, update on table public.inventory_items to authenticated;
grant select, insert, update on table public.location_sets to authenticated;
grant select, insert, update on table public.shopping_items to authenticated;
grant select, insert, update on table public.household_settings to authenticated;
revoke delete on table public.inventory_items, public.shopping_items from public, anon, authenticated;

create or replace function public.join_household_by_invite(p_invite_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  target_household uuid;
begin
  if auth.uid() is null then
    raise exception 'Du skal være logget ind';
  end if;

  select id into target_household
  from public.households
  where lower(invite_code) = lower(trim(p_invite_code))
  limit 1;

  if target_household is null then
    raise exception 'Invitationkoden blev ikke fundet';
  end if;

  insert into public.household_members(household_id, user_id, role)
  values (target_household, auth.uid(), 'member')
  on conflict(household_id, user_id) do nothing;

  return target_household;
end;
$$;

revoke all on function public.join_household_by_invite(text) from public, anon;
grant execute on function public.join_household_by_invite(text) to authenticated;

do $$
declare
  table_name text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach table_name in array array['inventory_items', 'location_sets', 'shopping_items', 'household_settings']
    loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = table_name
      ) then
        execute format('alter publication supabase_realtime add table public.%I', table_name);
      end if;
    end loop;
  end if;
end;
$$;

create or replace function public.delete_empty_households()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count integer;
begin
  delete from public.households h
  where not exists (
    select 1
    from public.household_members m
    where m.household_id = h.id
  );
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.delete_empty_households() from public, anon, authenticated;
grant execute on function public.delete_empty_households() to service_role;
