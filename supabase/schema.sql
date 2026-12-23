-- Build and Fly: Supabase setup. Paste all of this into Supabase → SQL Editor and press Run.
-- It is safe to run again later (for updates): it keeps your classes and students.
--
-- How accounts work (no emails, no full names):
--   * A teacher creates a class in the game. The server makes up a class code (like FLY-K7P4Q) and the teacher
--     picks a teacher password.
--   * The teacher types the students' first names (or nicknames) into the class list.
--   * A student signs in with the class code, picks their name, and makes up a 4-digit PIN the first time.
--   * The teacher can reset a forgotten PIN, rename or remove a student.
-- PINs and passwords are hashed on the server with bcrypt (pgcrypto); the browser never stores them. After signing
-- in, the browser keeps only a random session token, and the server stores only that token's SHA-256 hash.
-- All tables are locked (row-level security with no policies): the game can only reach data through the
-- functions below, which check the session token every time.
-- Every name starts with bf_ so this can share a Supabase project with other games.

create extension if not exists pgcrypto with schema extensions;

-- ---------- Tables ----------
create table if not exists public.bf_classes (
  code text primary key,
  title text not null default '',
  teacher_hash text not null,
  settings jsonb,
  fails int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.bf_students (
  id uuid primary key default gen_random_uuid(),
  class_code text not null references public.bf_classes(code) on delete cascade,
  name text not null,
  name_key text not null,
  is_teacher boolean not null default false,
  pin_hash text,
  fails int not null default 0,
  locked_until timestamptz,
  state jsonb,
  summary jsonb,
  updated_at timestamptz,
  created_at timestamptz not null default now(),
  unique (class_code, name_key)
);
create table if not exists public.bf_sessions (
  token_hash text primary key,
  student_id uuid not null references public.bf_students(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
create table if not exists public.bf_answers (
  id bigserial primary key,
  student_id uuid not null references public.bf_students(id) on delete cascade,
  question_id text, topic text, tier int, correct boolean, attempt int, earned int,
  chosen text,          -- the answer the student picked (shows misconceptions)
  ms int,               -- how long they took, in milliseconds
  at timestamptz not null default now()
);
create index if not exists bf_answers_student on public.bf_answers(student_id, at);
create table if not exists public.bf_flights (
  id bigserial primary key,
  student_id uuid not null references public.bf_students(id) on delete cascade,
  mission text, result text, km real, hours real, fuel_used_l real, fuel_bill int, repair_bill int,
  build jsonb, extra jsonb,
  at timestamptz not null default now()
);
create index if not exists bf_flights_student on public.bf_flights(student_id, at);
-- everything else worth knowing: tunnel use, predict-and-test challenges (with explanations), time in each tab
create table if not exists public.bf_events (
  id bigserial primary key,
  student_id uuid not null references public.bf_students(id) on delete cascade,
  kind text not null,
  data jsonb,
  at timestamptz not null default now()
);
create index if not exists bf_events_student on public.bf_events(student_id, kind, at);
-- each student's best recorded flight on each route, for ghost races
create table if not exists public.bf_ghosts (
  student_id uuid not null references public.bf_students(id) on delete cascade,
  route text not null,
  secs real not null,
  path jsonb not null,
  at timestamptz not null default now(),
  primary key (student_id, route)
);

alter table public.bf_classes enable row level security;
alter table public.bf_students enable row level security;
alter table public.bf_sessions enable row level security;
alter table public.bf_answers enable row level security;
alter table public.bf_flights enable row level security;
alter table public.bf_events enable row level security;
alter table public.bf_ghosts enable row level security;
revoke all on public.bf_classes, public.bf_students, public.bf_sessions, public.bf_answers, public.bf_flights, public.bf_events, public.bf_ghosts from anon, authenticated;

-- ---------- Helpers (not callable from the page) ----------
create or replace function public.bf_name_key(n text) returns text language sql immutable as $$
  select lower(regexp_replace(btrim(coalesce(n, '')), '\s+', ' ', 'g'))
$$;
create or replace function public.bf_clean_name(n text) returns text language plpgsql immutable as $$
declare v text := regexp_replace(btrim(coalesce(n, '')), '\s+', ' ', 'g');
begin
  if length(v) < 1 or length(v) > 20 then raise exception 'Names must be 1 to 20 characters.'; end if;
  if v ~ '[@<>/\\]' then raise exception 'Use a first name or nickname only (no emails or symbols).'; end if;
  return v;
end $$;
create or replace function public.bf_new_session(sid uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare tok text := encode(gen_random_bytes(24), 'hex');
begin
  insert into bf_sessions(token_hash, student_id) values (encode(digest(tok, 'sha256'), 'hex'), sid);
  delete from bf_sessions where student_id = sid and last_seen < now() - interval '180 days';
  return tok;
end $$;
-- who a token belongs to; raises if it is not valid
create or replace function public.bf_who(p_token text) returns public.bf_students
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students; h text := encode(digest(coalesce(p_token, ''), 'sha256'), 'hex');
begin
  select st.* into s from bf_sessions se join bf_students st on st.id = se.student_id where se.token_hash = h;
  if s.id is null then raise exception 'SIGNED_OUT: Please sign in again.'; end if;
  update bf_sessions set last_seen = now() where token_hash = h and last_seen < now() - interval '1 hour';
  return s;
end $$;
create or replace function public.bf_teacher(p_token text) returns public.bf_students
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_who(p_token);
begin
  if not s.is_teacher then raise exception 'Only the teacher can do that.'; end if;
  return s;
end $$;

-- ---------- Teacher: create a class, sign in ----------
create or replace function public.bf_create_class(p_title text, p_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare c text; sid uuid; alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; i int;
begin
  if length(coalesce(p_password, '')) < 6 then raise exception 'The teacher password needs at least 6 characters.'; end if;
  loop
    c := 'FLY-';
    for i in 1..5 loop c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
    exit when not exists (select 1 from bf_classes where code = c);
  end loop;
  insert into bf_classes(code, title, teacher_hash) values (c, left(btrim(coalesce(p_title, '')), 60), crypt(p_password, gen_salt('bf', 8)));
  insert into bf_students(class_code, name, name_key, is_teacher) values (c, 'Teacher', 'teacher', true) returning id into sid;
  return jsonb_build_object('code', c, 'token', bf_new_session(sid), 'name', 'Teacher', 'title', left(btrim(coalesce(p_title, '')), 60), 'teacher', true);
end $$;

create or replace function public.bf_teacher_login(p_code text, p_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare k bf_classes; sid uuid;
begin
  select * into k from bf_classes where code = upper(btrim(p_code));
  if k.code is null then raise exception 'No class has that code.'; end if;
  if k.locked_until > now() then raise exception 'Too many wrong passwords. Try again in a few minutes.'; end if;
  if crypt(coalesce(p_password, ''), k.teacher_hash) <> k.teacher_hash then
    update bf_classes set fails = fails + 1, locked_until = case when fails + 1 >= 5 then now() + interval '5 minutes' end where code = k.code;
    return jsonb_build_object('error', 'Wrong teacher password.'); -- returned, not raised, so the count of wrong tries is kept
  end if;
  update bf_classes set fails = 0, locked_until = null where code = k.code;
  select id into sid from bf_students where class_code = k.code and is_teacher;
  return jsonb_build_object('code', k.code, 'title', k.title, 'token', bf_new_session(sid), 'name', 'Teacher', 'teacher', true,
    'state', (select state from bf_students where id = sid));
end $$;

-- ---------- Students: see the class list, sign in ----------
-- Only first names come back, and only to someone who knows the class code.
create or replace function public.bf_class_names(p_code text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare k bf_classes;
begin
  select * into k from bf_classes where code = upper(btrim(p_code));
  if k.code is null then return null; end if;
  return jsonb_build_object('title', k.title, 'names',
    coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'new', s.pin_hash is null) order by s.name_key)
              from bf_students s where s.class_code = k.code and not s.is_teacher), '[]'::jsonb));
end $$;

create or replace function public.bf_student_login(p_code text, p_name text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students; first boolean := false;
begin
  if coalesce(p_pin, '') !~ '^[0-9]{4}$' then raise exception 'Your PIN is 4 digits.'; end if;
  select * into s from bf_students where class_code = upper(btrim(p_code)) and name_key = bf_name_key(p_name) and not is_teacher;
  if s.id is null then raise exception 'That name is not on the class list. Ask your teacher to add you.'; end if;
  if s.locked_until > now() then raise exception 'Too many wrong PINs. Wait a few minutes, or ask your teacher to reset your PIN.'; end if;
  if s.pin_hash is null then
    update bf_students set pin_hash = crypt(p_pin, gen_salt('bf', 8)), fails = 0, locked_until = null where id = s.id;
    first := true;
  elsif crypt(p_pin, s.pin_hash) <> s.pin_hash then
    update bf_students set fails = fails + 1, locked_until = case when fails + 1 >= 5 then now() + interval '5 minutes' end where id = s.id;
    return jsonb_build_object('error', 'Wrong PIN. Check with your teacher if you forgot it.'); -- returned, not raised, so the count is kept
  else
    update bf_students set fails = 0, locked_until = null where id = s.id;
  end if;
  return jsonb_build_object('token', bf_new_session(s.id), 'name', s.name, 'code', s.class_code, 'teacher', false, 'first', first,
    'title', (select title from bf_classes where code = s.class_code), 'state', s.state);
end $$;

-- pick up where you left off on this computer
create or replace function public.bf_resume(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_who(p_token);
begin
  return jsonb_build_object('name', s.name, 'code', s.class_code, 'teacher', s.is_teacher, 'state', s.state,
    'title', (select title from bf_classes where code = s.class_code));
end $$;

create or replace function public.bf_sign_out(p_token text) returns void
language sql security definer set search_path = public, extensions as $$
  delete from bf_sessions where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;

-- ---------- Saving and logging ----------
-- a number from saved data, or 0 if it is anything else
create or replace function public.bf_num(j jsonb) returns numeric language sql immutable as $$
  select case when jsonb_typeof(j) = 'number' then j::text::numeric else 0 end
$$;
-- Saving. The most the game pays between two saves is about $5,650 (the last mission, its set bonus and a landing), so
-- a save with over $10,000 more to spend than the one before is noted for the teacher. The save itself still goes through.
create or replace function public.bf_save(p_token text, p_state jsonb, p_summary jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_who(p_token); was numeric; now_ numeric;
begin
  if pg_column_size(p_state) > 600000 then raise exception 'Save is too big.'; end if;
  select bf_num(state->'earned') - bf_num(state->'spent') into was from bf_students where id = s.id for update;
  now_ := bf_num(p_state->'earned') - bf_num(p_state->'spent');
  if now_ - coalesce(was, 0) > 10000 and not s.is_teacher
     -- (the teacher test panel gives money too)
     and not exists (select 1 from bf_events e where e.student_id = s.id and e.kind = 'test' and e.at > now() - interval '5 minutes') then
    insert into bf_events(student_id, kind, data) values (s.id, 'jump', jsonb_build_object('from', coalesce(was, 0), 'to', now_));
  end if;
  update bf_students set state = p_state, summary = p_summary, updated_at = now() where id = s.id;
end $$;

create or replace function public.bf_log_answer(p_token text, p jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_who(p_token);
begin
  insert into bf_answers(student_id, question_id, topic, tier, correct, attempt, earned, chosen, ms)
  values (s.id, left(p->>'id', 40), left(p->>'topic', 60), (p->>'tier')::int, (p->>'correct')::boolean, (p->>'attempt')::int,
          round((p->>'earned')::numeric)::int, left(p->>'chosen', 200), least(3600000, greatest(0, round((p->>'ms')::numeric)::int)));
end $$;

create or replace function public.bf_log_flight(p_token text, p jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_who(p_token);
begin
  insert into bf_flights(student_id, mission, result, km, hours, fuel_used_l, fuel_bill, repair_bill, build, extra)
  values (s.id, left(p->>'m', 40), left(p->>'res', 40), (p->>'km')::real, (p->>'h')::real, (p->>'used')::real,
          round((p->>'fuelBill')::numeric)::int, round((p->>'repair')::numeric)::int, p->'build', p->'extra');
end $$;

create or replace function public.bf_log_event(p_token text, p_kind text, p_data jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_who(p_token);
begin
  if pg_column_size(p_data) > 20000 then raise exception 'Too much data.'; end if;
  insert into bf_events(student_id, kind, data) values (s.id, left(p_kind, 30), p_data);
end $$;

-- ---------- Ghost races ----------
create or replace function public.bf_ghost_save(p_token text, p_route text, p_secs real, p_path jsonb) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_who(p_token); old real;
begin
  if pg_column_size(p_path) > 120000 then raise exception 'Flight path is too big.'; end if;
  select secs into old from bf_ghosts where student_id = s.id and route = left(p_route, 40);
  if old is not null and old <= p_secs then return false; end if;
  insert into bf_ghosts(student_id, route, secs, path) values (s.id, left(p_route, 40), p_secs, p_path)
  on conflict (student_id, route) do update set secs = excluded.secs, path = excluded.path, at = now();
  return true;
end $$;

-- the five fastest classmates on a route (yours included)
create or replace function public.bf_ghosts(p_token text, p_route text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_who(p_token);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('name', t.name, 'secs', t.secs, 'path', t.path, 'me', t.id = s.id) order by t.secs)
    from (select st.id, st.name, g.secs, g.path from bf_ghosts g join bf_students st on st.id = g.student_id
          where st.class_code = s.class_code and g.route = p_route order by g.secs limit 5) t), '[]'::jsonb);
end $$;

-- ---------- Class: leaderboard and settings ----------
create or replace function public.bf_leaderboard(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_who(p_token);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('n', st.name, 'cls', st.class_code, 'top', st.summary->'top', 'acc', st.summary->'acc',
      'earned', st.summary->'earned', 'rec', coalesce(st.summary->'rec', '{}'::jsonb)))
    from bf_students st where st.class_code = s.class_code and not st.is_teacher and st.summary is not null), '[]'::jsonb);
end $$;

create or replace function public.bf_settings(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_who(p_token);
begin
  return (select settings from bf_classes where code = s.class_code);
end $$;

create or replace function public.bf_save_settings(p_token text, p_settings jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_teacher(p_token);
begin
  update bf_classes set settings = p_settings where code = s.class_code;
end $$;

-- ---------- Teacher: the class list ----------
create or replace function public.bf_roster(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_teacher(p_token);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name, 'hasPin', st.pin_hash is not null,
      'locked', coalesce(st.locked_until > now(), false), 'summary', st.summary, 'at', st.updated_at) order by st.name_key)
    from bf_students st where st.class_code = s.class_code and not st.is_teacher), '[]'::jsonb);
end $$;

create or replace function public.bf_add_students(p_token text, p_names text[]) returns int
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_teacher(p_token); n text; added int := 0; v text;
begin
  if coalesce(array_length(p_names, 1), 0) > 80 then raise exception 'Add at most 80 names at a time.'; end if;
  if (select count(*) from bf_students where class_code = s.class_code) + coalesce(array_length(p_names, 1), 0) > 200 then
    raise exception 'A class can have at most 200 students.'; end if;
  foreach n in array coalesce(p_names, '{}') loop
    if btrim(coalesce(n, '')) = '' then continue; end if;
    v := bf_clean_name(n);
    insert into bf_students(class_code, name, name_key) values (s.class_code, v, bf_name_key(v)) on conflict do nothing;
    if found then added := added + 1; end if;
  end loop;
  return added;
end $$;

create or replace function public.bf_reset_pin(p_token text, p_student uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_teacher(p_token);
begin
  update bf_students set pin_hash = null, fails = 0, locked_until = null where id = p_student and class_code = s.class_code and not is_teacher;
  delete from bf_sessions where student_id = p_student;
end $$;

create or replace function public.bf_rename_student(p_token text, p_student uuid, p_name text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_teacher(p_token); v text := bf_clean_name(p_name);
begin
  if exists (select 1 from bf_students where class_code = s.class_code and name_key = bf_name_key(v) and id <> p_student) then
    raise exception 'Someone in the class already has that name.'; end if;
  update bf_students set name = v, name_key = bf_name_key(v) where id = p_student and class_code = s.class_code and not is_teacher;
end $$;

create or replace function public.bf_remove_student(p_token text, p_student uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_teacher(p_token);
begin
  delete from bf_students where id = p_student and class_code = s.class_code and not is_teacher;
end $$;

create or replace function public.bf_change_password(p_token text, p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_teacher(p_token);
begin
  if length(coalesce(p_password, '')) < 6 then raise exception 'The teacher password needs at least 6 characters.'; end if;
  update bf_classes set teacher_hash = crypt(p_password, gen_salt('bf', 8)) where code = s.class_code;
end $$;

-- ---------- Teacher: what the class understands ----------
-- By topic and by question (first tries only), the most common wrong answers, timing,
-- predict-and-test results with explanations, and how much each student used each part of the game.
create or replace function public.bf_report(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_teacher(p_token);
begin
  return jsonb_build_object(
    'topics', coalesce((select jsonb_agg(t) from (
        select a.topic, count(*) as n, round(100.0 * avg(case when a.correct then 1 else 0 end)) as pct, round(avg(a.ms) / 1000.0, 1) as secs,
               count(distinct a.student_id) as students
        from bf_answers a join bf_students st on st.id = a.student_id
        where st.class_code = s.class_code and not st.is_teacher and a.attempt = 1 group by a.topic order by 3) t), '[]'::jsonb),
    'questions', coalesce((select jsonb_agg(q) from (
        select a.question_id as id, count(*) as n, round(100.0 * avg(case when a.correct then 1 else 0 end)) as pct,
               round(avg(a.ms) / 1000.0, 1) as secs,
               (select a2.chosen from bf_answers a2 join bf_students s2 on s2.id = a2.student_id
                 where s2.class_code = s.class_code and a2.question_id = a.question_id and not a2.correct and a2.attempt = 1
                 group by a2.chosen order by count(*) desc limit 1) as wrong,
               (select count(*) from bf_answers a2 join bf_students s2 on s2.id = a2.student_id
                 where s2.class_code = s.class_code and a2.question_id = a.question_id and not a2.correct and a2.attempt = 1) as nwrong
        from bf_answers a join bf_students st on st.id = a.student_id
        where st.class_code = s.class_code and not st.is_teacher and a.attempt = 1 group by a.question_id having count(*) >= 1 order by 3, 2 desc limit 40) q), '[]'::jsonb),
    'fast', coalesce((select jsonb_agg(f) from (
        select st.name, count(*) filter (where a.ms < 2500) as quick, count(*) as n
        from bf_answers a join bf_students st on st.id = a.student_id
        where st.class_code = s.class_code and not st.is_teacher and a.at > now() - interval '14 days'
        group by st.name having count(*) filter (where a.ms < 2500) >= 5 order by 2 desc limit 15) f), '[]'::jsonb),
    'predictions', coalesce((select jsonb_agg(p) from (
        select e.data->>'id' as id, max(e.data->>'q') as q, max(e.data->>'answer') as answer, count(*) as n, round(100.0 * avg(case when (e.data->>'right')::boolean then 1 else 0 end)) as pct
        from bf_events e join bf_students st on st.id = e.student_id
        where st.class_code = s.class_code and not st.is_teacher and e.kind = 'predict' group by 1 order by 3) p), '[]'::jsonb),
    'explanations', coalesce((select jsonb_agg(x) from (
        select st.name, e.data->>'id' as id, e.data->>'q' as q, e.data->>'pick' as pick, (e.data->>'right')::boolean as right, e.data->>'why' as why, e.at
        from bf_events e join bf_students st on st.id = e.student_id
        where st.class_code = s.class_code and not st.is_teacher and e.kind = 'explain' and coalesce(e.data->>'why', '') <> ''
        order by e.at desc limit 60) x), '[]'::jsonb),
    'usage', coalesce((select jsonb_agg(u) from (
        select st.name,
          (select count(*) from bf_answers a where a.student_id = st.id) as answers,
          (select count(*) from bf_flights f where f.student_id = st.id) as flights,
          (select count(*) from bf_events e where e.student_id = st.id and e.kind = 'predict') as predictions,
          (select coalesce(sum((e.data->>'secs')::real), 0)::int from bf_events e where e.student_id = st.id and e.kind = 'tab' and e.data->>'tab' = 'tunnel') as tunnel_secs,
          (select coalesce(sum((e.data->>'secs')::real), 0)::int from bf_events e where e.student_id = st.id and e.kind = 'tab') as total_secs,
          (select count(distinct e.data->>'part') from bf_events e where e.student_id = st.id and e.kind = 'tunnel') as parts
        from bf_students st where st.class_code = s.class_code and not st.is_teacher order by st.name_key) u), '[]'::jsonb)
  );
end $$;

-- ---------- Teacher: does each student's money match their work? ----------
-- The saved game (state) comes from the student's browser. Answers, flights and ring courses are also logged one by
-- one as they happen, so the game can add those up and compare (see moneyCheck in js/main.js).
-- Every line of one student's money since it was first tracked (or since a test-panel reset): question pay from the
-- answers log, everything else from 'money' events. The first line is what they had when the history began.
create or replace function public.bf_money_lines(sid uuid) returns table (at timestamptz, k int, id bigint, w text, q text, a numeric)
language sql stable set search_path = public, extensions as $$
  with r as (select coalesce(max(e.id), 0) as id from bf_events e where e.student_id = sid and e.kind = 'test' and e.data->>'a' = 'Reset my progress'),
  s as (select e.id, e.at from bf_events e, r where e.student_id = sid and e.kind = 'money' and e.data->>'w' = 'start' and e.id > r.id order by e.id limit 1)
  select e.at, 0, e.id, left(e.data->>'w', 80), null::text, bf_num(e.data->'a') from bf_events e, s
    where e.student_id = sid and e.kind = 'money' and (e.id = s.id or (e.id > s.id and e.data->>'w' <> 'start'))
  union all
  select n.at, 1, n.id, 'q', n.question_id, n.earned::numeric from bf_answers n, s
    where n.student_id = sid and n.at > s.at and n.earned > 0
$$;
create or replace function public.bf_money_book(p_token text, p_student uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_teacher(p_token);
begin
  if not exists (select 1 from bf_students t where t.id = p_student and t.class_code = s.class_code) then raise exception 'That student is not in your class.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', z.at, 'w', z.w, 'q', z.q, 'a', z.a, 'b', z.b) order by z.n desc) from (
    select y.*, sum(y.a) over (order by y.at, y.k, y.id) as b, row_number() over (order by y.at, y.k, y.id) as n
    from bf_money_lines(p_student) y order by n desc limit 300) z), '[]'::jsonb);
end $$;
create or replace function public.bf_money(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare s bf_students := bf_teacher(p_token);
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', st.id, 'earned', bf_num(st.state->'earned'), 'spent', bf_num(st.state->'spent'),
      'book', (select jsonb_build_object('start', max(b.a) filter (where b.w = 'start'), 'total', sum(b.a), 'peak', max(b.run)) from (
                  select l.a, l.w, sum(l.a) over (order by l.at, l.k, l.id) as run from bf_money_lines(st.id) l) b),
      'answers', (select coalesce(sum(least(greatest(a.earned, 0), 203)), 0) from bf_answers a where a.student_id = st.id and a.correct),
      'done', (select coalesce(jsonb_agg(distinct f.mission), '[]'::jsonb) from bf_flights f where f.student_id = st.id and f.result = 'success'),
      'lands', (select coalesce(jsonb_object_agg(l.k, l.n), '{}'::jsonb) from (select coalesce(f.extra->>'land', 'unknown') as k, count(*) as n
                  from bf_flights f where f.student_id = st.id and f.result = 'success' group by 1) l),
      'bills', (select coalesce(sum(coalesce(f.fuel_bill, 0) + coalesce(f.repair_bill, 0) + bf_num(f.extra->'hail')), 0) from bf_flights f where f.student_id = st.id),
      'predict', (select count(distinct e.data->>'id') from bf_events e where e.student_id = st.id and e.kind = 'predict'),
      'events', (select count(*) from bf_events e where e.student_id = st.id and e.kind = 'flightEvent' and e.data->>'right' = 'true'),
      -- big jumps in the last 60 days, since the last "Reset my progress"
      'jumps', (select coalesce(jsonb_agg(jsonb_build_object('at', j.at, 'from', j.data->'from', 'to', j.data->'to') order by j.at), '[]'::jsonb) from (
                  select e.at, e.data from bf_events e where e.student_id = st.id and e.kind = 'jump' and e.at > now() - interval '60 days'
                    and e.at > coalesce((select max(r.at) from bf_events r where r.student_id = st.id and r.kind = 'test' and r.data->>'a' = 'Reset my progress'), '-infinity')
                  order by e.at desc limit 5) j),
      'rings', (select count(*) from bf_events e where e.student_id = st.id and e.kind = 'ring'),
      'tests', (select coalesce(jsonb_object_agg(t.a, t.n), '{}'::jsonb) from (select coalesce(e.data->>'a', '') as a, count(*) as n
                  from bf_events e where e.student_id = st.id and e.kind = 'test' group by 1) t)))
    from bf_students st where st.class_code = s.class_code and not st.is_teacher and st.state is not null), '[]'::jsonb);
end $$;

-- ---------- Who can call what ----------
-- only this game's functions (other games in the same project are left alone)
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'bf\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
grant execute on function
  public.bf_create_class(text, text), public.bf_teacher_login(text, text), public.bf_class_names(text),
  public.bf_student_login(text, text, text), public.bf_resume(text), public.bf_sign_out(text),
  public.bf_save(text, jsonb, jsonb), public.bf_log_answer(text, jsonb), public.bf_log_flight(text, jsonb),
  public.bf_log_event(text, text, jsonb), public.bf_ghost_save(text, text, real, jsonb), public.bf_ghosts(text, text),
  public.bf_leaderboard(text), public.bf_settings(text), public.bf_save_settings(text, jsonb),
  public.bf_roster(text), public.bf_add_students(text, text[]), public.bf_reset_pin(text, uuid),
  public.bf_rename_student(text, uuid, text), public.bf_remove_student(text, uuid), public.bf_change_password(text, text),
  public.bf_report(text), public.bf_money(text), public.bf_money_book(text, uuid)
to anon, authenticated;
