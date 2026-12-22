begin;

-- Removing a flavor or brand that still has stock. The leftover items are recorded as a
-- removal: they leave the stock, no money moves, and it can be undone from History.
create table public.removals (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  voided_at timestamptz
);
create index removals_user on public.removals (user_id, created_at);

create table public.removal_items (
  removal_id uuid not null references public.removals (id),
  batch_id uuid not null references public.batches (id),
  user_id uuid not null references auth.users (id) on delete cascade,
  qty integer not null check (qty > 0),
  primary key (removal_id, batch_id)
);
create index removal_items_batch on public.removal_items (batch_id);
create index removal_items_user on public.removal_items (user_id);

alter table public.removals enable row level security;
alter table public.removal_items enable row level security;
create policy "read own" on public.removals for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.removal_items for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.removals, public.removal_items from anon, authenticated;
grant select on public.removals, public.removal_items to authenticated;

create or replace view public.v_batches with (security_invoker = true) as
select b.id, b.user_id, b.product_id, b.restock_id, b.seq, b.unit_cost, b.qty,
       b.qty - coalesce((
         select sum(sb.qty) from public.sale_batches sb
         join public.sales s on s.id = sb.sale_id
         where sb.batch_id = b.id and s.voided_at is null), 0)::int
       - coalesce((
         select sum(i.qty) from public.removal_items i
         join public.removals x on x.id = i.removal_id
         where i.batch_id = b.id and x.voided_at is null), 0)::int as remaining
from public.batches b
join public.restocks r on r.id = b.restock_id
where r.voided_at is null;

-- The cash log from 0002, plus removals.
create or replace view public.v_cash_log with (security_invoker = true) as
select 'sale' as kind, id, created_at, voided_at,
       case when opening then 'Opening utang' else brand || ' ' || product end || case when qty > 1 and brand <> '' then ' x' || qty else '' end as title,
       concat_ws(', ',buyer,'Total ₱'||total) as detail, coalesce((select sum(amount) from public.payments where sale_id=v_sales.id and at_sale),0) as amount, case when not opening then profit end profit, balance
from public.v_sales
union all
select 'payment', y.id, y.created_at, coalesce(y.voided_at, s.voided_at),
       'Payment from ' || coalesce(s.buyer, 'buyer'), s.brand || ' ' || s.product, y.amount, null, null
from public.payments y join public.v_sales s on s.id = y.sale_id
where not y.at_sale
union all
select 'restock', r.id, r.created_at, r.voided_at,
       case when r.is_opening then 'Starting stock' else 'Restock' end || ', ' || b.qty || case when b.qty = 1 then ' item' else ' items' end,
       concat_ws(', ',b.brands,case when not r.is_opening then 'Puhunan ₱'||r.from_capital||', tubo ₱'||r.from_profit||', personal ₱'||r.new_money end), -(r.from_capital+r.from_profit), null, null
from public.restocks r
cross join lateral (
  select sum(b.qty) as qty, string_agg(distinct br.name, ', ') as brands
  from public.batches b
  join public.products p on p.id = b.product_id
  join public.brands br on br.id = p.brand_id
  where b.restock_id = r.id) b
union all
select 'fund', id, created_at, voided_at,
       case kind when 'capital_in' then 'Added puhunan' when 'capital_out' then 'Took out puhunan'
                 when 'profit_in' then 'Added tubo' else 'Took out tubo' end,
       note, case when kind in ('capital_in', 'profit_in') then amount else -amount end, null, null
from public.fund_moves
union all
select 'removal', r.id, r.created_at, r.voided_at,
       'Removed stock, ' || i.qty || case when i.qty = 1 then ' item' else ' items' end,
       i.names || ', puhunan ₱' || i.cost, 0, null, null
from public.removals r
cross join lateral (
  select sum(l.qty) as qty, sum(l.cost) as cost, string_agg(l.name || ' ×' || l.qty, ', ' order by l.name) as names
  from (
    select br.name || ' ' || p.name as name, sum(ri.qty) as qty, sum(ri.qty * b.unit_cost) as cost
    from public.removal_items ri
    join public.batches b on b.id = ri.batch_id
    join public.products p on p.id = b.product_id
    join public.brands br on br.id = p.brand_id
    where ri.removal_id = r.id group by p.id, br.name, p.name) l) i;

-- Takes everything left of these flavors out of stock. p_stock is the number he was shown and
-- agreed to remove, so stock that changed on another device is never removed unseen.
create function public.remove_stock(p_products uuid[], p_stock int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.begin_write();
  rid uuid := gen_random_uuid();
  stock int;
begin
  select coalesce(sum(remaining), 0) into stock from public.v_batches where user_id = uid and product_id = any (p_products);
  if stock = 0 then return; end if;
  if stock is distinct from p_stock then
    raise exception 'There is still stock: % left. Refresh the page and check before removing.', stock;
  end if;
  insert into public.removals (id, user_id) values (rid, uid);
  insert into public.removal_items (removal_id, batch_id, user_id, qty)
  select rid, id, uid, remaining from public.v_batches
  where user_id = uid and product_id = any (p_products) and remaining > 0;
  update public.holds set released = true where user_id = uid and product_id = any (p_products) and not released;
end $$;

drop function public.archive_product(uuid);
create function public.archive_product(p_id uuid, p_stock int default 0)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.begin_write();
begin
  update public.products set archived_at = now() where id = p_id and user_id = uid and archived_at is null;
  if not found then return; end if; -- already removed: saving twice does nothing
  perform public.remove_stock(array[p_id], p_stock);
end $$;

drop function public.archive_brand(uuid);
create function public.archive_brand(p_id uuid, p_stock int default 0)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.begin_write();
begin
  update public.brands set archived_at = now() where id = p_id and user_id = uid and archived_at is null;
  if not found then return; end if;
  perform public.remove_stock(array(select id from public.products where brand_id = p_id and user_id = uid), p_stock);
end $$;

-- Undo from 0002, plus removals.
create or replace function public.void_entry(p_kind text, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.begin_write();
  pid uuid;
begin
  if p_kind = 'sale' then
    if exists(select from public.sales where id=p_id and user_id=uid and receipt<>id) then raise exception 'Undo the whole receipt.'; end if;
    update public.sales set voided_at = now() where id = p_id and user_id = uid and voided_at is null returning product_id into pid;
    for pid in select product_id from public.sales where user_id=uid and (id=p_id or receipt=p_id) and product_id is not null loop
      update public.sales set voided_at=now() where receipt=p_id and user_id=uid and voided_at is null; -- the stock is back, so its flavor must be visible again
      begin
        update public.brands set archived_at = null
        where archived_at is not null and id = (select brand_id from public.products where id = pid);
        update public.products set archived_at = null where archived_at is not null and id = pid;
      exception when unique_violation then
        raise exception 'This flavor was removed and its name is used again. Rename the new one first.';
      end;
    end loop;
  elsif p_kind = 'payment' then
    if exists (select 1 from public.payments where id = p_id and user_id = uid and at_sale) then
      raise exception 'This payment is part of a sale. Undo the sale instead.';
    end if;
    update public.payments set voided_at = now() where (id = p_id or collection=(select collection from public.payments where id=p_id and user_id=uid)) and user_id = uid and voided_at is null;
  elsif p_kind = 'restock' then
    if exists (select 1 from public.v_batches where user_id = uid and restock_id = p_id and remaining < qty) then
      raise exception 'Some of this restock is already sold or removed. Undo that first.';
    end if;
    update public.restocks set voided_at = now() where id = p_id and user_id = uid and voided_at is null;
    if exists(select from public.v_products where user_id=uid and on_hand<0) then raise exception 'Release the reservations on this stock first.'; end if;
  elsif p_kind = 'removal' then
    update public.removals set voided_at = now() where id = p_id and user_id = uid and voided_at is null;
    if not found then return; end if;
    begin -- the stock is back, so its flavor must be visible again
      update public.brands set archived_at = null
      where archived_at is not null and user_id = uid and id in (
        select p.brand_id from public.removal_items i join public.batches b on b.id = i.batch_id
        join public.products p on p.id = b.product_id where i.removal_id = p_id);
      update public.products set archived_at = null
      where archived_at is not null and user_id = uid and id in (
        select b.product_id from public.removal_items i join public.batches b on b.id = i.batch_id where i.removal_id = p_id);
    exception when unique_violation then
      raise exception 'This flavor was removed and its name is used again. Rename the new one first.';
    end;
  elsif p_kind = 'fund' then
    update public.fund_moves set voided_at = now() where id = p_id and user_id = uid and voided_at is null;
  else
    raise exception 'Unknown entry type.';
  end if;
end $$;

revoke all on function public.remove_stock(uuid[], int), public.archive_product(uuid, int), public.archive_brand(uuid, int)
  from public, anon, authenticated;
grant execute on function public.archive_product(uuid, int), public.archive_brand(uuid, int) to authenticated;
commit;
