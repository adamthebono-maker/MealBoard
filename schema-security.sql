-- Run this once in Supabase SQL Editor.
-- It enables RLS and creates per-user policies for all MealBoard tables.
-- Safe to re-run: existing policies with these names are replaced.

alter table public.recipes enable row level security;
alter table public.meal_plans enable row level security;
alter table public.meal_entries enable row level security;
alter table public.shopping_lists enable row level security;
alter table public.shopping_items enable row level security;
alter table public.pantry_items enable row level security;
alter table public.favourites enable row level security;

drop policy if exists "MealBoard own recipes" on public.recipes;
create policy "MealBoard own recipes" on public.recipes
for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "MealBoard own meal plans" on public.meal_plans;
create policy "MealBoard own meal plans" on public.meal_plans
for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "MealBoard own meal entries" on public.meal_entries;
create policy "MealBoard own meal entries" on public.meal_entries
for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "MealBoard own shopping lists" on public.shopping_lists;
create policy "MealBoard own shopping lists" on public.shopping_lists
for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "MealBoard own shopping items" on public.shopping_items;
create policy "MealBoard own shopping items" on public.shopping_items
for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "MealBoard own pantry items" on public.pantry_items;
create policy "MealBoard own pantry items" on public.pantry_items
for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "MealBoard own favourites" on public.favourites;
create policy "MealBoard own favourites" on public.favourites
for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
