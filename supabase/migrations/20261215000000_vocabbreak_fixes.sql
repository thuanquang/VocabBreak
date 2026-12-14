-- VocabBreak 2.0.1 database fixes. Safe to run more than once; touches only vb_* objects.

-- The custom-word limit counted rows on every insert attempt, including upserts that turn
-- into updates of an existing word. At the limit, every word push failed (even deletions),
-- so the account could never get back under it. Only brand-new words count now.
create or replace function public.vb_custom_words_quota()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.vb_custom_words where user_id = new.user_id and id = new.id) then
    return new;
  end if;
  if (select count(*) from public.vb_custom_words where user_id = new.user_id) >= 5000 then
    raise exception 'custom word limit reached' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
