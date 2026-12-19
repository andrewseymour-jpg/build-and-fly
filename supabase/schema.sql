-- Build and fly: Supabase schema. Paste into Supabase → SQL Editor → Run. Safe to run again.
-- Students sign in with Google; a profile row is created automatically on their first sign-in.
-- Teachers are profiles with is_teacher = true (set it by hand, see the bottom of this file).

-- Profiles: one per signed-in person
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  class_code text,
  is_teacher boolean not null default false,
  created_at timestamptz not null default now()
);

-- Create the profile when someone signs in for the first time
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Is the person calling a teacher? (security definer so policies can use it without recursion)
create or replace function public.is_teacher() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_teacher from public.profiles where id = auth.uid()), false)
$$;

-- Game progress: the whole save (state) plus a summary the teacher table reads
create table if not exists public.progress (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  state jsonb not null,
  summary jsonb,
  updated_at timestamptz not null default now()
);

-- Every answer attempt, for assessment
create table if not exists public.answers (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  question_id text not null,
  topic text,
  tier int,
  correct boolean not null,
  attempt int not null,
  earned int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists answers_user on public.answers(user_id, created_at);

-- Every flight
create table if not exists public.flights (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  mission text not null,
  result text not null,
  km int, hours real, fuel_used_l int, fuel_bill int, repair_bill int,
  build jsonb,
  created_at timestamptz not null default now()
);
create index if not exists flights_user on public.flights(user_id, created_at);

-- Row Level Security: students see and write only their own rows; teachers read everything.
alter table public.profiles enable row level security;
alter table public.progress enable row level security;
alter table public.answers  enable row level security;
alter table public.flights  enable row level security;

drop policy if exists "own profile read" on public.profiles;
create policy "own profile read" on public.profiles for select using (id = auth.uid() or public.is_teacher());
drop policy if exists "own profile update" on public.profiles;
create policy "own profile update" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
-- Students may only change their name and class code (so nobody can make themselves a teacher)
revoke update on public.profiles from authenticated, anon;
grant update (display_name, class_code) on public.profiles to authenticated;

drop policy if exists "own progress" on public.progress;
create policy "own progress" on public.progress for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "teacher reads progress" on public.progress;
create policy "teacher reads progress" on public.progress for select using (public.is_teacher());

drop policy if exists "own answers insert" on public.answers;
create policy "own answers insert" on public.answers for insert with check (user_id = auth.uid());
drop policy if exists "answers read" on public.answers;
create policy "answers read" on public.answers for select using (user_id = auth.uid() or public.is_teacher());

drop policy if exists "own flights insert" on public.flights;
create policy "own flights insert" on public.flights for insert with check (user_id = auth.uid());
drop policy if exists "flights read" on public.flights;
create policy "flights read" on public.flights for select using (user_id = auth.uid() or public.is_teacher());

-- Leaderboard for one class: names and progress only, no emails or answers
-- Class settings: the teacher's design challenges and weather. Everyone signed in reads; only teachers write.
create table if not exists public.class_settings (
  class_code text primary key,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.class_settings enable row level security;
drop policy if exists "settings read" on public.class_settings;
create policy "settings read" on public.class_settings for select to authenticated using (true);
drop policy if exists "settings teacher insert" on public.class_settings;
create policy "settings teacher insert" on public.class_settings for insert with check (public.is_teacher());
drop policy if exists "settings teacher update" on public.class_settings;
create policy "settings teacher update" on public.class_settings for update using (public.is_teacher()) with check (public.is_teacher());

drop function if exists public.class_leaderboard(text);
create or replace function public.class_leaderboard(code text)
returns table (display_name text, class_code text, top int, acc int, earned int, rec jsonb)
language sql stable security definer set search_path = public as $$
  select p.display_name, p.class_code,
         coalesce((g.summary->>'top')::int, 0), coalesce((g.summary->>'acc')::int, 0), coalesce((g.summary->>'earned')::int, 0), coalesce(g.summary->'rec', '{}'::jsonb)
  from public.progress g join public.profiles p on p.id = g.user_id
  where auth.uid() is not null and (code = '' or p.class_code = code)
  order by 3 desc, 5 desc
  limit 50
$$;
grant execute on function public.class_leaderboard(text) to authenticated;

-- Handy views for your own analysis in the Supabase table editor or exports
create or replace view public.answer_stats with (security_invoker = true) as
  select a.question_id, a.topic, a.tier, count(*) as attempts,
         round(100.0 * avg(case when a.correct then 1 else 0 end), 1) as pct_correct,
         round(100.0 * avg(case when a.correct and a.attempt = 1 then 1 else 0 end) filter (where a.attempt = 1), 1) as pct_first_try
  from public.answers a group by 1, 2, 3;

-- AFTER you sign in once yourself, make yourself a teacher (replace the email):
-- update public.profiles set is_teacher = true where email = 'you@yourschool.ca';
