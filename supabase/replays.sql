-- Duelality's saved replays. Run once in the Supabase dashboard: SQL Editor > New query > paste > Run. Safe to run again.
-- It shares a project with Kingsmarrow and touches nothing of Kingsmarrow's: everything here starts with duelality_.
-- The game uses the public (publishable) key, so these rules are the only protection: visitors can read replays, and can
-- only add one through duelality_save_replay() below. They cannot change or delete anything.

begin;

create table if not exists public.duelality_replays (
  id        uuid        primary key,          -- made by the game, so sending the same replay twice keeps one
  played_at timestamptz not null,
  saved_at  timestamptz not null default now(),
  format    integer     not null,             -- which version of the game can play it
  mode      text        not null check (mode in ('bot', 'duel')),
  type      text        not null check (type in ('kills', 'time')),
  goal      integer     not null check (goal between 1 and 1000),       -- kills or minutes
  seconds   integer     not null check (seconds between 0 and 7200),
  winner    integer,                          -- place in players, from 0
  players   jsonb       not null,             -- [{ name, look, frags, deaths }]
  size      integer     not null,             -- of data, in characters
  data      text        not null              -- the replay: gzip, as base64
);
create index if not exists duelality_replays_newest on public.duelality_replays (played_at desc, id desc);
create index if not exists duelality_replays_saved on public.duelality_replays (saved_at);

alter table public.duelality_replays enable row level security;
drop policy if exists "anyone can watch replays" on public.duelality_replays;
create policy "anyone can watch replays" on public.duelality_replays for select to anon using (true);
revoke all on public.duelality_replays from anon, authenticated;
grant select on public.duelality_replays to anon;

-- Saves one replay. 'saved' (also if it was there already), 'busy' (try again later) or 'refused' (it is not a proper replay).
create or replace function public.duelality_save_replay(p_id uuid, p_played_at timestamptz, p_meta jsonb, p_data text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  people jsonb;
  recent record;
begin
  if p_id is null or p_played_at is null or p_meta is null or p_data is null
    or char_length(p_data) not between 100 and 5000000 or p_data !~ '^H4sI[A-Za-z0-9+/]+={0,2}$' then
    return 'refused';
  end if;
  if jsonb_typeof(p_meta->'players') is distinct from 'array' or jsonb_array_length(p_meta->'players') not between 2 and 8 then
    return 'refused';
  end if;
  select jsonb_agg(jsonb_build_object('name', left(p->>'name', 20), 'look', left(p->>'look', 20), 'frags', (p->>'frags')::integer, 'deaths', (p->>'deaths')::integer) order by n)
    into people from jsonb_array_elements(p_meta->'players') with ordinality as t(p, n);

  if exists (select 1 from jsonb_array_elements(people) as t(p) where coalesce(btrim(p->>'name'), '') = '' or p->>'look' is null or p->>'frags' is null or p->>'deaths' is null) then
    return 'refused';
  end if;

  perform pg_advisory_xact_lock(730146); -- one at a time
  if exists (select 1 from public.duelality_replays r where r.id = p_id) then return 'saved'; end if;

  -- So nobody can flood the database, which Kingsmarrow uses too.
  select count(*) as saves, coalesce(sum(r.size), 0) as size into recent from public.duelality_replays r where r.saved_at > now() - interval '1 hour';
  if recent.saves >= 120 or recent.size + char_length(p_data) > 40000000 then return 'busy'; end if;

  insert into public.duelality_replays (id, played_at, format, mode, type, goal, seconds, winner, players, size, data)
  values (p_id, greatest(least(p_played_at, now()), now() - interval '60 days'), (p_meta->>'format')::integer, p_meta->>'mode', p_meta->>'type', (p_meta->>'limit')::integer,
    (p_meta->>'seconds')::integer, (p_meta->>'winner')::integer, people, char_length(p_data), p_data);

  -- At most 200 MB in all. Beyond that the oldest replays make room.
  delete from public.duelality_replays r using (
    select o.id, sum(o.size) over (order by o.played_at desc, o.id desc) as total from public.duelality_replays o
  ) old where r.id = old.id and r.id <> p_id and old.total > 200000000;
  return 'saved';
exception when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
  return 'refused';
end;
$$;

revoke all on function public.duelality_save_replay(uuid, timestamptz, jsonb, text) from public, anon, authenticated;
grant execute on function public.duelality_save_replay(uuid, timestamptz, jsonb, text) to anon;

notify pgrst, 'reload schema'; -- so the game can see it at once

commit;
