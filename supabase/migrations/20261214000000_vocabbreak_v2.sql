-- VocabBreak v2 — optional account sync.
--
-- Additive only: creates new vb_* tables next to anything already in the project and
-- never drops or alters existing objects. Safe to run more than once.
--
-- Model: the extension is local-first. Each device pushes rows it changed and pulls rows
-- changed elsewhere using `synced_at` (set by the server) as a cursor. Conflicts are
-- last-write-wins on the client's timestamp, enforced here so an old device can't
-- overwrite newer progress.

-- ───────────────────────────────── helpers ─────────────────────────────────

create or replace function public.vb_touch_synced_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- clock_timestamp(), not now(): rows in one batch get distinct cursors.
  new.synced_at := clock_timestamp();
  return new;
end;
$$;

-- ───────────────────────────────── profiles ────────────────────────────────

create table if not exists public.vb_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  settings_updated_at bigint not null default 0,
  synced_at timestamptz not null default clock_timestamp(),
  constraint vb_profiles_settings_size check (pg_column_size(settings) <= 16384)
);

create or replace function public.vb_profiles_lww()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.settings_updated_at < old.settings_updated_at then
    return null; -- keep the newer row
  end if;
  return new;
end;
$$;

drop trigger if exists vb_profiles_lww on public.vb_profiles;
create trigger vb_profiles_lww before update on public.vb_profiles
  for each row execute function public.vb_profiles_lww();
drop trigger if exists vb_profiles_synced on public.vb_profiles;
create trigger vb_profiles_synced before insert or update on public.vb_profiles
  for each row execute function public.vb_touch_synced_at();

-- ─────────────────────────────── card progress ─────────────────────────────

create table if not exists public.vb_card_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  card_id text not null,
  state jsonb not null,
  due_at bigint not null,
  reviewed_at bigint not null,
  synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, card_id),
  constraint vb_card_progress_id_len check (char_length(card_id) between 1 and 120),
  constraint vb_card_progress_state_size check (pg_column_size(state) <= 4096)
);

create index if not exists vb_card_progress_user_synced on public.vb_card_progress (user_id, synced_at);

create or replace function public.vb_card_progress_lww()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.reviewed_at < old.reviewed_at then
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists vb_card_progress_lww on public.vb_card_progress;
create trigger vb_card_progress_lww before update on public.vb_card_progress
  for each row execute function public.vb_card_progress_lww();
drop trigger if exists vb_card_progress_synced on public.vb_card_progress;
create trigger vb_card_progress_synced before insert or update on public.vb_card_progress
  for each row execute function public.vb_touch_synced_at();

-- ──────────────────────────────── custom words ─────────────────────────────

create table if not exists public.vb_custom_words (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  data jsonb not null,
  deleted boolean not null default false,
  updated_at bigint not null,
  synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  constraint vb_custom_words_id_len check (char_length(id) between 1 and 120),
  constraint vb_custom_words_data_size check (pg_column_size(data) <= 8192)
);

create index if not exists vb_custom_words_user_synced on public.vb_custom_words (user_id, synced_at);

create or replace function public.vb_custom_words_lww()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.updated_at < old.updated_at then
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists vb_custom_words_lww on public.vb_custom_words;
create trigger vb_custom_words_lww before update on public.vb_custom_words
  for each row execute function public.vb_custom_words_lww();
drop trigger if exists vb_custom_words_synced on public.vb_custom_words;
create trigger vb_custom_words_synced before insert or update on public.vb_custom_words
  for each row execute function public.vb_touch_synced_at();

-- Keep one account from filling the database.
create or replace function public.vb_custom_words_quota()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.vb_custom_words where user_id = new.user_id) >= 5000 then
    raise exception 'custom word limit reached' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists vb_custom_words_quota on public.vb_custom_words;
create trigger vb_custom_words_quota before insert on public.vb_custom_words
  for each row execute function public.vb_custom_words_quota();

-- ──────────────────────────────── device stats ─────────────────────────────

create table if not exists public.vb_device_stats (
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id text not null,
  stats jsonb not null,
  synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, device_id),
  constraint vb_device_stats_id_len check (char_length(device_id) between 1 and 64),
  constraint vb_device_stats_size check (pg_column_size(stats) <= 262144)
);

drop trigger if exists vb_device_stats_synced on public.vb_device_stats;
create trigger vb_device_stats_synced before insert or update on public.vb_device_stats
  for each row execute function public.vb_touch_synced_at();

-- ─────────────────────────── shared word cards (CMS) ───────────────────────
-- Optional: extra cards published from the dashboard, pulled by every install.

create table if not exists public.vb_cards (
  id text primary key,
  cefr text not null check (cefr in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  data jsonb not null,
  published boolean not null default false,
  updated_at timestamptz not null default clock_timestamp(),
  constraint vb_cards_data_size check (pg_column_size(data) <= 8192)
);

create index if not exists vb_cards_updated on public.vb_cards (updated_at);

create or replace function public.vb_cards_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists vb_cards_touch on public.vb_cards;
create trigger vb_cards_touch before insert or update on public.vb_cards
  for each row execute function public.vb_cards_touch();

-- ───────────────────────────── row level security ──────────────────────────

alter table public.vb_profiles enable row level security;
alter table public.vb_card_progress enable row level security;
alter table public.vb_custom_words enable row level security;
alter table public.vb_device_stats enable row level security;
alter table public.vb_cards enable row level security;

-- Only signed-in users touch their own rows; anonymous visitors get nothing.
revoke all on public.vb_profiles, public.vb_card_progress, public.vb_custom_words, public.vb_device_stats from anon;
grant select, insert, update, delete on public.vb_profiles, public.vb_card_progress, public.vb_custom_words, public.vb_device_stats to authenticated;
revoke all on public.vb_cards from anon, authenticated;
grant select on public.vb_cards to anon, authenticated;

drop policy if exists "own profile" on public.vb_profiles;
create policy "own profile" on public.vb_profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own progress" on public.vb_card_progress;
create policy "own progress" on public.vb_card_progress for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own words" on public.vb_custom_words;
create policy "own words" on public.vb_custom_words for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own stats" on public.vb_device_stats;
create policy "own stats" on public.vb_device_stats for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "read cards" on public.vb_cards;
create policy "read cards" on public.vb_cards for select to anon, authenticated using (true);

-- ───────────────────────────── delete my data ─────────────────────────────
-- Lets a signed-in user wipe everything they synced (Account → Delete synced data).

create or replace function public.vb_delete_my_data()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  delete from public.vb_card_progress where user_id = uid;
  delete from public.vb_custom_words where user_id = uid;
  delete from public.vb_device_stats where user_id = uid;
  delete from public.vb_profiles where user_id = uid;
end;
$$;

revoke all on function public.vb_delete_my_data() from public, anon;
grant execute on function public.vb_delete_my_data() to authenticated;
