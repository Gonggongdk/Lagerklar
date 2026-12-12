-- Lagerklar cloud setup for Supabase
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

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.inventory_items enable row level security;
alter table public.location_sets enable row level security;
alter table public.shopping_items enable row level security;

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

create policy "Members can view households"
on public.households for select
using (public.is_household_member(id));

create policy "Authenticated users can create households"
on public.households for insert
with check (auth.uid() is not null);

create policy "Members can view members"
on public.household_members for select
using (public.is_household_member(household_id));

create policy "Users can join themselves"
on public.household_members for insert
with check (user_id = auth.uid());

create policy "Members can view inventory"
on public.inventory_items for select
using (public.is_household_member(household_id));

create policy "Members can write inventory"
on public.inventory_items for insert
with check (public.is_household_member(household_id));

create policy "Members can update inventory"
on public.inventory_items for update
using (public.is_household_member(household_id));

create policy "Members can delete inventory"
on public.inventory_items for delete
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

create policy "Members can delete shopping"
ON public.shopping_items for delete
using (public.is_household_member(household_id));

create policy "Authenticated users can view households"
on public.households for select
using (auth.uid() is not null);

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

grant execute on function public.join_household_by_invite(text) to authenticated;
