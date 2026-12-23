-- Build and Fly: adds the teacher view's money check to a class server that is already set up.
-- Paste all of this into Supabase -> SQL Editor and press Run. It adds four functions and updates the one that saves a
-- student's game. No class, student or progress is touched, and it is safe to run twice. (schema.sql has the same code.)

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

revoke all on function public.bf_num(jsonb), public.bf_money_lines(uuid), public.bf_money(text), public.bf_money_book(text, uuid) from public, anon, authenticated;
grant execute on function public.bf_money(text), public.bf_money_book(text, uuid) to anon, authenticated;
notify pgrst, 'reload schema';
