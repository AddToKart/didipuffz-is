begin;

create table public.stock_shares (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code uuid not null unique default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 60)
);

alter table public.stock_shares enable row level security;
revoke all on table public.stock_shares from public, anon, authenticated;

create function public.get_stock_share()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('code', s.code, 'title', s.title)
  from public.stock_shares s
  where s.user_id = auth.uid()
$$;

create function public.publish_stock_share(p_title text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := public.begin_write();
  page_title text := btrim(p_title);
  share_code uuid;
begin
  if page_title is null or char_length(page_title) not between 1 and 60 then
    raise exception 'Enter a stock page name between 1 and 60 characters.';
  end if;

  insert into public.stock_shares (user_id, title)
  values (owner_id, page_title)
  on conflict (user_id) do update set title = excluded.title
  returning code into share_code;

  return jsonb_build_object('code', share_code, 'title', page_title);
end
$$;

create function public.unpublish_stock_share()
returns void
language plpgsql security definer set search_path = '' as $$
declare owner_id uuid := public.begin_write();
begin
  delete from public.stock_shares where user_id = owner_id;
end
$$;

-- The share code identifies one shop. Export only its available flavors.
-- v_products already excludes archived catalog entries and subtracts active holds.
create function public.get_shared_stock(p_code uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'title', s.title,
    'brands', coalesce((
      select jsonb_agg(
        jsonb_build_object('name', catalog.brand, 'items', catalog.items)
        order by lower(catalog.brand), catalog.brand
      )
      from (
        select b.name as brand, jsonb_agg(
          jsonb_build_object('name', p.name, 'available', p.on_hand)
          order by lower(p.name), p.name
        ) as items
        from public.v_products p
        join public.brands b on b.id = p.brand_id and b.user_id = s.user_id
        where p.user_id = s.user_id and p.on_hand > 0
        group by b.id, b.name
      ) catalog
    ), '[]'::jsonb)
  )
  from public.stock_shares s
  where s.code = p_code
$$;

revoke all on function public.get_stock_share(), public.publish_stock_share(text),
  public.unpublish_stock_share(), public.get_shared_stock(uuid) from public, anon, authenticated;
grant execute on function public.get_stock_share(), public.publish_stock_share(text),
  public.unpublish_stock_share() to authenticated;
grant execute on function public.get_shared_stock(uuid) to anon, authenticated;

commit;
