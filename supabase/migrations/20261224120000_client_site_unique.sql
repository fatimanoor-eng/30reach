-- Duplicate clients (4 Dec 2026): one client per website.
--
-- • site_host(url): the website's host, the same way the app compares them (src/lib/client-rules.ts
--   siteHost): no scheme, no www., no path / query / port, lower case. "https://www.ObuHealth.com/about"
--   → "obuhealth.com". Null when there's no usable host.
-- • A unique rule on it for every client that isn't the Demo client. Archived clients count (they block:
--   restore them instead); deleted clients are gone (delete-client removes the row), so they don't.
--   This is what stops two people creating the same client at the same moment.
-- • client_for_site(url, except): the client that uses a website, for Add client's checks (and scan-site,
--   before it spends any credits) and Client settings. Runs as the caller: the team's RLS applies.
--
-- Before the rule: if two clients already share a website (archived sites didn't block until now), the
-- migration stops and names them, and nothing is applied. Change one's website (or delete it), then run
-- it again.

create or replace function public.site_host(p_url text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case when h like '%.%' and h !~ '\s' then h end
  from (
    select regexp_replace(
             regexp_replace(
               regexp_replace(
                 regexp_replace(
                   -- after the scheme, up to the first / ? or #
                   split_part(split_part(split_part(
                     regexp_replace(lower(btrim(p_url)), '^https?://', ''), '/', 1), '?', 1), '#', 1),
                   '^.*@', ''),          -- user:password@
                 ':[0-9]*$', ''),        -- :8080
               '\.$', ''),              -- "acme.com." (then www., as the app does)
             '^www\.', '') as h
    where p_url is not null
      and btrim(p_url) <> ''
      -- another scheme isn't a website ("ftp://…"); like the app, "x:y@host" reads as a login + host
      and (lower(btrim(p_url)) !~ '^[a-z][a-z0-9+.-]*://' or lower(btrim(p_url)) ~ '^https?://')
  ) s
$$;

grant execute on function public.site_host(text) to authenticated, service_role;

do $$
declare
  dup text;
begin
  select string_agg(format('%s (%s)', host, names), '; ' order by host)
    into dup
  from (
    select public.site_host(website) as host,
           string_agg(name || case when archived_at is not null then ', archived' else '' end, ' / '
                      order by name) as names
    from public.clients
    where not is_demo and public.site_host(website) is not null
    group by 1
    having count(*) > 1
  ) d;
  if dup is not null then
    raise exception 'Clients share a website: %', dup
      using hint = 'Change one client''s website in Client settings (or delete it), then run this again.';
  end if;
end
$$;

create unique index clients_site_host_key
  on public.clients (public.site_host(website))
  where not is_demo;

create or replace function public.client_for_site(p_url text, p_except uuid default null)
returns table (id uuid, slug text, name text, archived_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.id, c.slug, c.name, c.archived_at
  from public.clients c
  where not c.is_demo
    and public.site_host(p_url) is not null
    and public.site_host(c.website) = public.site_host(p_url)
    and (p_except is null or c.id <> p_except)
  limit 1
$$;

revoke execute on function public.client_for_site(text, uuid) from public, anon;
grant execute on function public.client_for_site(text, uuid) to authenticated, service_role;
