insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'speakytrans-shares',
  'speakytrans-shares',
  true,
  262144000,
  array['video/mp4', 'video/webm', 'image/jpeg']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.video_shares (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) <= 120),
  video_path text not null,
  thumbnail_path text not null,
  video_type text not null check (video_type in ('video/mp4', 'video/webm')),
  video_size_bytes bigint not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '10 days'),
  check (video_path = owner_id::text || '/' || id::text || case when video_type = 'video/mp4' then '.mp4' else '.webm' end),
  check (thumbnail_path = owner_id::text || '/' || id::text || '.jpg')
);

alter table public.video_shares
  add column if not exists expires_at timestamptz,
  add column if not exists video_size_bytes bigint;

update public.video_shares
set expires_at = coalesce(expires_at, created_at + interval '10 days'),
    video_size_bytes = coalesce(video_size_bytes, 262144000)
where expires_at is null or video_size_bytes is null;

alter table public.video_shares
  alter column expires_at set default (now() + interval '10 days'),
  alter column expires_at set not null,
  alter column video_size_bytes set not null;

create index if not exists video_shares_expiry_idx
  on public.video_shares (expires_at);
create index if not exists video_shares_owner_expiry_idx
  on public.video_shares (owner_id, expires_at);

create or replace function public.set_speakytrans_share_expiry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_at := now();
  new.expires_at := new.created_at + interval '10 days';
  return new;
end;
$$;

drop trigger if exists set_speakytrans_share_expiry on public.video_shares;
create trigger set_speakytrans_share_expiry
before insert on public.video_shares
for each row execute function public.set_speakytrans_share_expiry();

create or replace function public.reserve_video_share(
  p_id uuid,
  p_title text,
  p_video_type text,
  p_video_size_bytes bigint
)
returns table (
  id uuid,
  video_path text,
  thumbnail_path text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid;
  reserved_bytes bigint;
begin
  current_user_id := auth.uid();
  if current_user_id is null then
    raise exception 'Sign in is required to create a share link.';
  end if;
  if p_title is null or char_length(trim(p_title)) not between 1 and 120 then
    raise exception 'Share titles must contain between 1 and 120 characters.';
  end if;
  if p_video_type is null or p_video_type not in ('video/mp4', 'video/webm') then
    raise exception 'Only MP4 and WebM videos can be shared.';
  end if;
  if p_video_size_bytes is null or p_video_size_bytes <= 0 or p_video_size_bytes > 262144000 then
    raise exception 'Share videos must be 250 MiB or smaller.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(current_user_id::text, 0));

  select coalesce(sum(s.video_size_bytes + 2097152), 0)
  into reserved_bytes
  from public.video_shares s
  where s.owner_id = current_user_id
    and s.expires_at > now();

  if reserved_bytes + p_video_size_bytes + 2097152 > 1073741824 then
    raise exception 'Your active shared videos have reached the 1 GiB storage limit. Revoke a share or wait for shares to expire.';
  end if;

  insert into public.video_shares (
    id,
    owner_id,
    title,
    video_path,
    thumbnail_path,
    video_type,
    video_size_bytes
  )
  values (
    p_id,
    current_user_id,
    trim(p_title),
    current_user_id::text || '/' || p_id::text || case when p_video_type = 'video/mp4' then '.mp4' else '.webm' end,
    current_user_id::text || '/' || p_id::text || '.jpg',
    p_video_type,
    p_video_size_bytes
  );

  return query
  select s.id, s.video_path, s.thumbnail_path, s.expires_at
  from public.video_shares s
  where s.id = p_id and s.owner_id = current_user_id;
end;
$$;

revoke all on function public.reserve_video_share(uuid, text, text, bigint) from public, anon, authenticated;
grant execute on function public.reserve_video_share(uuid, text, text, bigint) to authenticated;

alter table public.video_shares enable row level security;

drop policy if exists "SpeakyTrans users create their own share pages" on public.video_shares;
drop policy if exists "SpeakyTrans users read their own share pages" on public.video_shares;
create policy "SpeakyTrans users read their own share pages"
on public.video_shares
for select
to authenticated
using (owner_id = (select auth.uid()));

drop policy if exists "SpeakyTrans users revoke their own share pages" on public.video_shares;
create policy "SpeakyTrans users revoke their own share pages"
on public.video_shares
for delete
to authenticated
using (owner_id = (select auth.uid()));

revoke all on public.video_shares from anon, authenticated;
grant select, delete on public.video_shares to authenticated;

create or replace view public.public_video_shares with (security_invoker = false) as
select id, title, video_path, thumbnail_path, video_type, created_at, expires_at
from public.video_shares;

grant select on public.public_video_shares to anon, authenticated;

drop trigger if exists enforce_speakytrans_share_storage_limits on storage.objects;
drop function if exists public.enforce_speakytrans_share_storage_limits();

drop policy if exists "SpeakyTrans users upload their own share videos" on storage.objects;
create policy "SpeakyTrans users upload their own share videos"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'speakytrans-shares'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1
    from public.video_shares s
    where s.owner_id = (select auth.uid())
      and s.expires_at > now()
      and (
        (
          s.video_path = name
          and case
            when coalesce(metadata->>'size', '') ~ '^[0-9]+$'
              then (metadata->>'size')::bigint <= s.video_size_bytes
            else false
          end
        )
        or (
          s.thumbnail_path = name
          and case
            when coalesce(metadata->>'size', '') ~ '^[0-9]+$'
              then (metadata->>'size')::bigint <= 2097152
            else false
          end
        )
      )
  )
);

drop policy if exists "SpeakyTrans users revoke their own share videos" on storage.objects;
create policy "SpeakyTrans users revoke their own share videos"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'speakytrans-shares'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
