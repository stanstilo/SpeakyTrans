create table if not exists public.voice_assets (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id text,
  storage_path text not null unique,
  provider text not null check (provider in ('azure', 'elevenlabs', 'separation')),
  voice_id text,
  language text,
  mime_type text not null,
  duration_seconds double precision,
  character_count integer not null default 0 check (character_count >= 0),
  text_hash text,
  created_at timestamptz not null default now(),
  check (storage_path like owner_id::text || '/voice-assets/' || id::text || '.%')
);

create index if not exists voice_assets_owner_created_idx
  on public.voice_assets (owner_id, created_at desc);
create index if not exists voice_assets_project_idx
  on public.voice_assets (owner_id, project_id, created_at desc);
create index if not exists voice_assets_cache_idx
  on public.voice_assets (owner_id, provider, voice_id, language, text_hash)
  where text_hash is not null;

alter table public.voice_assets enable row level security;
drop policy if exists "Users read their own voice assets" on public.voice_assets;
create policy "Users read their own voice assets"
on public.voice_assets for select to authenticated
using (owner_id = (select auth.uid()));
drop policy if exists "Users create their own voice assets" on public.voice_assets;
create policy "Users create their own voice assets"
on public.voice_assets for insert to authenticated
with check (owner_id = (select auth.uid()));
drop policy if exists "Users delete their own voice assets" on public.voice_assets;
create policy "Users delete their own voice assets"
on public.voice_assets for delete to authenticated
using (owner_id = (select auth.uid()));
revoke all on public.voice_assets from anon, authenticated;
grant select, insert, delete on public.voice_assets to authenticated;

create table if not exists public.voice_custom_voices (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider = 'elevenlabs'),
  provider_voice_id text not null,
  name text not null check (char_length(name) between 1 and 80),
  language text,
  created_at timestamptz not null default now(),
  unique (provider, provider_voice_id)
);

create index if not exists voice_custom_voices_owner_idx
  on public.voice_custom_voices (owner_id, created_at desc);

alter table public.voice_custom_voices enable row level security;
drop policy if exists "Users read their own custom voices" on public.voice_custom_voices;
create policy "Users read their own custom voices"
on public.voice_custom_voices for select to authenticated
using (owner_id = (select auth.uid()));
revoke all on public.voice_custom_voices from anon, authenticated;
grant select on public.voice_custom_voices to authenticated;

create table if not exists public.voice_usage (
  request_id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id text,
  provider text not null check (provider in ('azure', 'elevenlabs')),
  character_count integer not null check (character_count > 0),
  estimated_cost_usd numeric(12, 6),
  status text not null check (status in ('reserved', 'completed', 'failed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists voice_usage_owner_month_idx
  on public.voice_usage (owner_id, created_at desc)
  where status in ('reserved', 'completed');

alter table public.voice_usage enable row level security;
drop policy if exists "Users read their own voice usage" on public.voice_usage;
create policy "Users read their own voice usage"
on public.voice_usage for select to authenticated
using (owner_id = (select auth.uid()));
revoke all on public.voice_usage from anon, authenticated;
grant select on public.voice_usage to authenticated;

drop function if exists public.reserve_voice_generation(uuid, text, text, integer);
drop function if exists public.finish_voice_generation(uuid, boolean, numeric);

create or replace function public.reserve_voice_generation(
  p_user_id uuid,
  p_request_id uuid,
  p_project_id text,
  p_provider text,
  p_character_count integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := p_user_id;
  monthly_characters bigint;
  recent_requests bigint;
begin
  if auth.role() <> 'service_role' or current_user_id is null then
    raise exception 'A verified Voice API request is required to generate a voiceover.';
  end if;
  if p_provider not in ('azure', 'elevenlabs')
    or p_character_count is null
    or p_character_count < 1
    or p_character_count > 5000
    or (p_project_id is not null and char_length(p_project_id) > 160) then
    raise exception 'The voice generation request is invalid.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(current_user_id::text || ':voice', 0));
  select count(*)
    into recent_requests
    from public.voice_usage u
   where u.owner_id = current_user_id
     and u.created_at >= now() - interval '1 hour'
     and (
       u.status = 'completed'
       or (u.status = 'failed' and u.created_at >= now() - interval '1 hour')
       or (u.status = 'reserved' and u.created_at >= now() - interval '15 minutes')
     );
  if recent_requests >= 30 then
    raise exception 'The hourly voice-generation request limit has been reached. Try again later.';
  end if;

  select coalesce(sum(u.character_count), 0)
    into monthly_characters
    from public.voice_usage u
   where u.owner_id = current_user_id
     and u.created_at >= date_trunc('month', now())
     and (
       u.status = 'completed'
       or (u.status = 'reserved' and u.created_at >= now() - interval '15 minutes')
     );

  if monthly_characters + p_character_count > 20000 then
    raise exception 'The monthly voice-generation limit of 20,000 characters has been reached.';
  end if;

  insert into public.voice_usage (
    request_id, owner_id, project_id, provider, character_count, status
  ) values (
    p_request_id, current_user_id, p_project_id, p_provider, p_character_count, 'reserved'
  );
end;
$$;

create or replace function public.finish_voice_generation(
  p_user_id uuid,
  p_request_id uuid,
  p_success boolean,
  p_estimated_cost_usd numeric default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := p_user_id;
begin
  if auth.role() <> 'service_role' or current_user_id is null then
    raise exception 'A verified Voice API request is required to update voice usage.';
  end if;
  if p_estimated_cost_usd is not null and p_estimated_cost_usd < 0 then
    raise exception 'The estimated voice-generation cost is invalid.';
  end if;

  update public.voice_usage
     set status = case when p_success then 'completed' else 'failed' end,
         estimated_cost_usd = p_estimated_cost_usd,
         completed_at = now()
   where request_id = p_request_id
     and owner_id = current_user_id
     and status = 'reserved';

  if not found then
    raise exception 'The voice-generation request was not found or is already complete.';
  end if;
end;
$$;

revoke all on function public.reserve_voice_generation(uuid, uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.finish_voice_generation(uuid, uuid, boolean, numeric) from public, anon, authenticated;
grant execute on function public.reserve_voice_generation(uuid, uuid, text, text, integer) to service_role;
grant execute on function public.finish_voice_generation(uuid, uuid, boolean, numeric) to service_role;
