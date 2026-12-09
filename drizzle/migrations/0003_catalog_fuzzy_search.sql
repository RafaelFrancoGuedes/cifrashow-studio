create extension if not exists pg_trgm with schema extensions;

create index if not exists catalog_songs_search_trgm_idx on public.catalog_songs using gin (search_key extensions.gin_trgm_ops);
create index if not exists catalog_songs_artist_trgm_idx on public.catalog_songs using gin (artist_key extensions.gin_trgm_ops);
create index if not exists catalog_songs_title_prefix_idx on public.catalog_songs (title_key text_pattern_ops);
create index if not exists catalog_songs_artist_prefix_idx on public.catalog_songs (artist_key text_pattern_ops);

-- Songs whose title or artist contains every typed word (partial words count); with few hits, close spellings are added.
create or replace function public.search_catalog_songs(words text[], max_rows integer default 60)
returns table (id uuid, title text, artist text, key text)
language plpgsql stable
set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  longest text;
  phrase text := array_to_string(words, ' ');
  lim integer := least(greatest(coalesce(max_rows, 60), 1), 100);
  found_rows integer;
begin
  select w into longest from unnest(words) w where length(w) > 0 order by length(w) desc limit 1;
  if longest is null then return; end if;
  if length(longest) < 3 then
    return query select s.id, s.title, s.artist, s.key from public.catalog_songs s
      where (s.title_key like longest || '%' or s.artist_key like longest || '%')
        and not exists (select 1 from unnest(words) w where s.search_key not like '%' || w || '%')
      order by s.downloads desc, s.title limit lim;
    return;
  end if;
  return query select s.id, s.title, s.artist, s.key from public.catalog_songs s
    where s.search_key like '%' || longest || '%'
      and not exists (select 1 from unnest(words) w where s.search_key not like '%' || w || '%')
    order by (case when s.title_key like phrase || '%' then 0 when s.artist_key like phrase || '%' then 1 else 2 end), s.downloads desc, s.title
    limit lim;
  get diagnostics found_rows = row_count;
  if found_rows >= 8 then return; end if;
  return query select s.id, s.title, s.artist, s.key from public.catalog_songs s
    where longest <% s.search_key
      and not exists (select 1 from unnest(words) w where case when length(w) < 4 then s.search_key not like '%' || w || '%' else not (w <% s.search_key) end)
      and exists (select 1 from unnest(words) w where s.search_key not like '%' || w || '%')
    order by word_similarity(phrase, s.search_key) desc, s.downloads desc, s.title
    limit lim - found_rows;
end $$;

-- Artists of the catalog whose name contains every typed word (or is spelled almost like it), with their song counts.
create or replace function public.search_catalog_artists(words text[], max_rows integer default 6)
returns table (artist text, songs bigint)
language plpgsql stable
set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  longest text;
  phrase text := array_to_string(words, ' ');
  lim integer := least(greatest(coalesce(max_rows, 6), 1), 20);
  found_rows integer;
begin
  select w into longest from unnest(words) w where length(w) > 0 order by length(w) desc limit 1;
  if longest is null then return; end if;
  if length(longest) < 3 then
    return query select mode() within group (order by s.artist), count(*) from public.catalog_songs s
      where s.artist_key like longest || '%'
        and not exists (select 1 from unnest(words) w where s.artist_key not like '%' || w || '%')
      group by s.artist_key order by count(*) desc limit lim;
    return;
  end if;
  return query select mode() within group (order by s.artist), count(*) from public.catalog_songs s
    where s.artist_key like '%' || longest || '%'
      and not exists (select 1 from unnest(words) w where s.artist_key not like '%' || w || '%')
    group by s.artist_key
    order by (s.artist_key like phrase || '%') desc, count(*) desc limit lim;
  get diagnostics found_rows = row_count;
  if found_rows > 0 then return; end if;
  return query select mode() within group (order by s.artist), count(*) from public.catalog_songs s
    where longest <% s.artist_key
      and not exists (select 1 from unnest(words) w where case when length(w) < 4 then s.artist_key not like '%' || w || '%' else not (w <% s.artist_key) end)
    group by s.artist_key
    order by word_similarity(phrase, s.artist_key) desc, count(*) desc limit lim;
end $$;

revoke execute on function public.search_catalog_songs(text[], integer) from public, anon;
revoke execute on function public.search_catalog_artists(text[], integer) from public, anon;
grant execute on function public.search_catalog_songs(text[], integer) to authenticated, service_role;
grant execute on function public.search_catalog_artists(text[], integer) to authenticated, service_role;