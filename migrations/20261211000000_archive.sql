-- Private storage plus the minimum read-only projection for invited colleagues.
create schema if not exists archive_private;
revoke all on schema archive_private from public, anon, authenticated;
create table archive_private.archive (
  owner_id text primary key references auth."user"(id) on delete cascade,
  revision bigint not null,
  body jsonb not null
);
create table archive_private.publications (
  owner_id text primary key references archive_private.archive(owner_id) on delete cascade,
  body jsonb not null
);
create table archive_private.invites (
  digest text primary key check (digest ~ '^[a-f0-9]{64}$'),
  owner_id text not null references archive_private.archive(owner_id) on delete cascade,
  expires_at timestamptz not null
);
create index archive_invites_owner on archive_private.invites(owner_id);
alter table archive_private.archive enable row level security;
alter table archive_private.publications enable row level security;
alter table archive_private.invites enable row level security;
revoke all on all tables in schema archive_private from public, anon, authenticated;

create function public.archive_read(p_owner text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', a.revision, 'state', a.body)
    from archive_private.archive a where a.owner_id = p_owner
$$;

create function public.archive_commit(p_owner text, p_expected bigint, p_state jsonb, p_publications jsonb, p_guests jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_expected = 0 then
    insert into archive_private.archive values (p_owner, 1, p_state)
      on conflict (owner_id) do nothing;
  else
    update archive_private.archive
      set revision = revision + 1, body = p_state
      where owner_id = p_owner and revision = p_expected;
  end if;
  if not found then return false; end if;
  insert into archive_private.publications values (p_owner, p_publications)
    on conflict (owner_id) do update set body = excluded.body;
  delete from archive_private.invites where owner_id = p_owner;
  insert into archive_private.invites(digest, owner_id, expires_at)
    select guest.digest, p_owner, guest.expires
    from jsonb_to_recordset(p_guests) as guest(digest text, expires timestamptz);
  return true;
end;
$$;

create function public.archive_guest(p_digest text, p_at timestamptz)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('entries', coalesce((
    select jsonb_agg(entry) from jsonb_array_elements(p.body) as items(entry)
    where entry->>'closesAt' is null or (entry->>'closesAt')::timestamptz > p_at
  ), '[]'::jsonb))
  from archive_private.invites g
  join archive_private.publications p on p.owner_id = g.owner_id
  where g.digest = p_digest and g.expires_at > p_at
$$;

revoke all on function public.archive_read(text) from public, anon, authenticated;
revoke all on function public.archive_commit(text, bigint, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.archive_guest(text, timestamptz) from public, anon, authenticated;
grant execute on function public.archive_read(text) to service_role;
grant execute on function public.archive_commit(text, bigint, jsonb, jsonb, jsonb) to service_role;
grant execute on function public.archive_guest(text, timestamptz) to service_role;
