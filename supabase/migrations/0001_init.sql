-- Inventory, sales, utang and the puhunan/tubo split.
--
-- Rules this file enforces:
--   * Events (restocks, sales, payments, fund moves) are never edited or deleted, only voided.
--   * Every total is computed from events. No stored running balances.
--   * A payment returns the puhunan of its sale first; anything above that is tubo.
--   * The app can only read tables. All writes go through the functions below.

-- ---------- tables ----------

create table public.brands (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  suggested_price numeric(10, 2) not null check (suggested_price >= 0),
  created_at timestamptz not null default clock_timestamp(), -- keeps the order of brands added in one import
  archived_at timestamptz
);
create unique index brands_name on public.brands (user_id, lower(name)) where archived_at is null;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  brand_id uuid not null references public.brands (id),
  name text not null check (btrim(name) <> ''),
  suggested_price numeric(10, 2) check (suggested_price >= 0), -- null: use the brand's price
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
create unique index products_name on public.products (brand_id, lower(name)) where archived_at is null;
create index products_user on public.products (user_id);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (btrim(name) <> '')
);
create unique index customers_name on public.customers (user_id, lower(name));

create table public.restocks (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  is_opening boolean not null default false, -- stock he already had; no money moves
  from_capital numeric(12, 2) not null default 0 check (from_capital >= 0),
  from_profit numeric(12, 2) not null default 0 check (from_profit >= 0),
  new_money numeric(12, 2) not null default 0 check (new_money >= 0),
  created_at timestamptz not null default now(),
  voided_at timestamptz
);
create index restocks_user on public.restocks (user_id, created_at);

create table public.batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  restock_id uuid not null references public.restocks (id),
  product_id uuid not null references public.products (id),
  seq bigint generated always as identity, -- first in, first out
  qty integer not null check (qty > 0),
  unit_cost numeric(10, 2) not null check (unit_cost >= 0)
);
create index batches_product on public.batches (product_id, seq);
create index batches_restock on public.batches (restock_id);
create index batches_user on public.batches (user_id);

create table public.sales (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  product_id uuid not null references public.products (id),
  customer_id uuid references public.customers (id),
  qty integer not null check (qty > 0),
  list_price numeric(10, 2) not null check (list_price >= 0), -- suggested price at that moment
  unit_price numeric(10, 2) not null check (unit_price >= 0), -- what he actually charged
  created_at timestamptz not null default now(),
  voided_at timestamptz
);
create index sales_user on public.sales (user_id, created_at);
create index sales_product on public.sales (product_id);

create table public.sale_batches (
  sale_id uuid not null references public.sales (id),
  batch_id uuid not null references public.batches (id),
  user_id uuid not null references auth.users (id) on delete cascade,
  qty integer not null check (qty > 0),
  primary key (sale_id, batch_id)
);
create index sale_batches_batch on public.sale_batches (batch_id);
create index sale_batches_user on public.sale_batches (user_id);

create table public.payments (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  sale_id uuid not null references public.sales (id),
  amount numeric(12, 2) not null check (amount > 0),
  at_sale boolean not null default false,
  created_at timestamptz not null default now(),
  voided_at timestamptz
);
create index payments_sale on public.payments (sale_id);
create index payments_user on public.payments (user_id, created_at);

create table public.fund_moves (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('capital_in', 'capital_out', 'profit_in', 'profit_out')),
  amount numeric(12, 2) not null check (amount > 0),
  note text,
  created_at timestamptz not null default now(),
  voided_at timestamptz
);
create index fund_moves_user on public.fund_moves (user_id, created_at);

-- ---------- access: read your own rows, write only through functions ----------

do $$
declare t text;
begin
  foreach t in array array['brands','products','customers','restocks','batches','sales','sale_batches','payments','fund_moves'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "read own" on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- ---------- views ----------

create view public.v_batches with (security_invoker = true) as
select b.id, b.user_id, b.product_id, b.restock_id, b.seq, b.unit_cost, b.qty,
       b.qty - coalesce((
         select sum(sb.qty) from public.sale_batches sb
         join public.sales s on s.id = sb.sale_id
         where sb.batch_id = b.id and s.voided_at is null), 0)::int as remaining
from public.batches b
join public.restocks r on r.id = b.restock_id
where r.voided_at is null;

create view public.v_products with (security_invoker = true) as
select p.id, p.user_id, p.brand_id, p.name,
       p.suggested_price as own_price,
       coalesce(p.suggested_price, br.suggested_price) as price,
       coalesce(st.on_hand, 0)::int as on_hand,
       coalesce(st.value, 0)::numeric as stock_value,
       (select b.unit_cost from public.v_batches b where b.product_id = p.id order by b.seq desc limit 1) as last_cost,
       coalesce((select sum(s.qty) from public.sales s where s.product_id = p.id and s.voided_at is null), 0)::int as sold
from public.products p
join public.brands br on br.id = p.brand_id
left join lateral (
  select sum(b.remaining) as on_hand, sum(b.remaining * b.unit_cost) as value
  from public.v_batches b where b.product_id = p.id
) st on true
where p.archived_at is null and br.archived_at is null;

create view public.v_sales with (security_invoker = true) as
select s.id, s.user_id, s.created_at, s.voided_at, s.qty, s.unit_price, s.list_price,
       p.name as product, br.name as brand, c.name as buyer,
       t.total, k.cost, y.paid,
       t.total - y.paid as balance,
       t.total - k.cost as profit,
       least(y.paid, k.cost) as capital_back,
       greatest(y.paid - k.cost, 0) as profit_in,
       greatest(s.list_price - s.unit_price, 0) * s.qty as discount
from public.sales s
join public.products p on p.id = s.product_id
join public.brands br on br.id = p.brand_id
left join public.customers c on c.id = s.customer_id
cross join lateral (select s.unit_price * s.qty as total) t
cross join lateral (
  select coalesce(sum(sb.qty * b.unit_cost), 0) as cost
  from public.sale_batches sb join public.batches b on b.id = sb.batch_id where sb.sale_id = s.id) k
cross join lateral (
  select coalesce(sum(amount), 0) as paid
  from public.payments where sale_id = s.id and voided_at is null) y;

-- Filters on auth.uid() itself because the functions below read it as the owner, where RLS does not apply.
create view public.v_summary with (security_invoker = true) as
with live as (
  select * from public.v_sales where user_id = (select auth.uid()) and voided_at is null
), sales as (
  select coalesce(sum(capital_back), 0) as capital_back,
         coalesce(sum(profit_in), 0) as profit_in,
         coalesce(sum(balance), 0) as owed
  from live
), month as (
  select coalesce(sum(qty), 0)::int as qty, coalesce(sum(total), 0) as total,
         coalesce(sum(profit), 0) as profit, coalesce(sum(discount), 0) as discount
  from live
  where created_at >= date_trunc('month', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'
), rs as (
  select coalesce(sum(from_capital), 0) as from_capital, coalesce(sum(from_profit), 0) as from_profit
  from public.restocks where user_id = (select auth.uid()) and voided_at is null
), mv as (
  select coalesce(sum(case kind when 'capital_in' then amount when 'capital_out' then -amount end), 0) as capital,
         coalesce(sum(case kind when 'profit_in' then amount when 'profit_out' then -amount end), 0) as profit
  from public.fund_moves where user_id = (select auth.uid()) and voided_at is null
), stock as (
  select coalesce(sum(remaining * unit_cost), 0) as value, coalesce(sum(remaining), 0)::int as qty
  from public.v_batches where user_id = (select auth.uid())
)
select mv.capital + sales.capital_back - rs.from_capital as capital,
       mv.profit + sales.profit_in - rs.from_profit as profit,
       sales.owed, stock.value as stock_value, stock.qty as stock_qty,
       month.qty as month_qty, month.total as month_total,
       month.profit as month_profit, month.discount as month_discount
from sales, month, rs, mv, stock;

create view public.v_activity with (security_invoker = true) as
select 'sale' as kind, id, created_at, voided_at,
       brand || ' ' || product || case when qty > 1 then ' x' || qty else '' end as title,
       buyer as detail, total as amount, profit, balance
from public.v_sales
union all
select 'payment', y.id, y.created_at, coalesce(y.voided_at, s.voided_at),
       'Payment from ' || coalesce(s.buyer, 'buyer'), s.brand || ' ' || s.product, y.amount, null, null
from public.payments y join public.v_sales s on s.id = y.sale_id
where not y.at_sale
union all
select 'restock', r.id, r.created_at, r.voided_at,
       case when r.is_opening then 'Starting stock' else 'Restock' end || ', ' || b.qty || case when b.qty = 1 then ' item' else ' items' end,
       b.brands, case when r.is_opening then 0 else -(r.from_capital + r.from_profit + r.new_money) end, null, null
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
from public.fund_moves;

revoke all on public.v_batches, public.v_products, public.v_sales, public.v_summary, public.v_activity from anon, authenticated;
grant select on public.v_batches, public.v_products, public.v_sales, public.v_summary, public.v_activity to authenticated;

-- ---------- functions ----------
-- Event functions take an id made by the app, so pressing save twice records it once.

-- Returns the caller, and makes their writes run one at a time so two devices cannot oversell.
create function public.begin_write() returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Please log in again.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  return uid;
end $$;

-- Creates or edits a brand and adds any flavors it does not have yet.
create function public.save_brand(p_id uuid, p_name text, p_price numeric, p_flavors text[] default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.begin_write();
begin
  if exists (select 1 from public.brands where user_id = uid and id <> p_id and archived_at is null and lower(name) = lower(btrim(p_name))) then
    raise exception 'You already have a brand named %.', btrim(p_name);
  end if;
  insert into public.brands (id, user_id, name, suggested_price)
  values (p_id, uid, btrim(p_name), p_price)
  on conflict (id) do update set name = excluded.name, suggested_price = excluded.suggested_price
  where public.brands.user_id = uid;
  if not found then raise exception 'Brand not found.'; end if;

  insert into public.products (user_id, brand_id, name)
  select uid, p_id, f.name
  from (select distinct on (lower(btrim(x))) btrim(x) as name, ord
        from unnest(p_flavors) with ordinality as u(x, ord) where btrim(x) <> ''
        order by lower(btrim(x)), ord) f
  where not exists (select 1 from public.products p
                    where p.brand_id = p_id and p.archived_at is null and lower(p.name) = lower(f.name))
  order by f.ord;
end $$;

create function public.save_product(p_id uuid, p_name text, p_price numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.begin_write();
begin
  update public.products set name = btrim(p_name), suggested_price = p_price where id = p_id and user_id = uid;
  if not found then raise exception 'Flavor not found.'; end if;
exception when unique_violation then
  raise exception 'This brand already has a flavor named %.', btrim(p_name);
end $$;

create function public.archive_product(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.begin_write();
begin
  if exists (select 1 from public.v_batches where user_id = uid and product_id = p_id and remaining > 0) then
    raise exception 'There is still stock of this flavor. Sell it first, or undo its restock.';
  end if;
  update public.products set archived_at = now() where id = p_id and user_id = uid and archived_at is null;
end $$;

create function public.archive_brand(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.begin_write();
begin
  if exists (select 1 from public.v_batches b join public.products p on p.id = b.product_id
             where b.user_id = uid and p.brand_id = p_id and b.remaining > 0) then
    raise exception 'This brand still has stock. Sell it first, or undo its restock.';
  end if;
  update public.brands set archived_at = now() where id = p_id and user_id = uid and archived_at is null;
end $$;

-- p_items: [{"product_id": "...", "qty": 5, "unit_cost": 135}, ...]
create function public.record_restock(
  p_id uuid, p_items jsonb, p_from_capital numeric default 0, p_from_profit numeric default 0,
  p_new_money numeric default 0, p_opening boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.begin_write();
  funds record;
  total numeric;
begin
  if exists (select 1 from public.restocks where id = p_id and user_id = uid) then return; end if;
  if coalesce(jsonb_array_length(p_items), 0) = 0 then raise exception 'Add at least one item.'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_items) as i(product_id uuid)
    left join public.products p on p.id = i.product_id and p.user_id = uid and p.archived_at is null
    where p.id is null) then
    raise exception 'One of these flavors no longer exists.';
  end if;

  select sum(qty * unit_cost) into total from jsonb_to_recordset(p_items) as i(qty int, unit_cost numeric(10, 2));
  if p_opening then
    if p_from_capital + p_from_profit + p_new_money <> 0 then raise exception 'Starting stock cannot use money.'; end if;
  else
    if p_from_capital + p_from_profit + p_new_money is distinct from total then
      raise exception 'The money used (%) does not match the restock total (%).', p_from_capital + p_from_profit + p_new_money, total;
    end if;
    select capital, profit into funds from public.v_summary;
    if p_from_capital > 0 and p_from_capital > funds.capital then raise exception 'Puhunan is only %.', funds.capital; end if;
    if p_from_profit > 0 and p_from_profit > funds.profit then raise exception 'Tubo is only %.', funds.profit; end if;
  end if;

  insert into public.restocks (id, user_id, is_opening, from_capital, from_profit, new_money)
  values (p_id, uid, p_opening, p_from_capital, p_from_profit, p_new_money);
  insert into public.batches (user_id, restock_id, product_id, qty, unit_cost)
  select uid, p_id, product_id, qty, unit_cost
  from jsonb_to_recordset(p_items) as i(product_id uuid, qty int, unit_cost numeric(10, 2));
end $$;

create function public.record_sale(
  p_id uuid, p_product_id uuid, p_qty int, p_unit_price numeric, p_paid numeric, p_buyer text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.begin_write();
  list numeric;
  stock int;
  buyer_name text := nullif(btrim(p_buyer), '');
  buyer_id uuid;
  need int := p_qty;
  take int;
  b record;
begin
  if exists (select 1 from public.sales where id = p_id and user_id = uid) then return; end if;
  if p_qty is null or p_qty < 1 then raise exception 'Quantity must be at least 1.'; end if;
  if p_unit_price is null or p_unit_price < 0 then raise exception 'Enter a price.'; end if;
  if p_paid is null or p_paid < 0 then raise exception 'Enter how much was paid.'; end if;

  select price, on_hand into list, stock from public.v_products where id = p_product_id and user_id = uid;
  if not found then raise exception 'This flavor no longer exists.'; end if;
  if stock < p_qty then raise exception 'Only % left in stock.', stock; end if;
  if p_paid > round(p_unit_price, 2) * p_qty then raise exception 'Paid is more than the total.'; end if;
  if p_paid < round(p_unit_price, 2) * p_qty and buyer_name is null then
    raise exception 'Enter the buyer''s name so you know who owes you.';
  end if;

  if buyer_name is not null then
    insert into public.customers (user_id, name) values (uid, buyer_name) on conflict do nothing;
    select id into buyer_id from public.customers where user_id = uid and lower(name) = lower(buyer_name);
  end if;

  insert into public.sales (id, user_id, product_id, customer_id, qty, list_price, unit_price)
  values (p_id, uid, p_product_id, buyer_id, p_qty, list, p_unit_price);

  for b in select id, remaining from public.v_batches
           where user_id = uid and product_id = p_product_id and remaining > 0 order by seq loop
    take := least(need, b.remaining);
    insert into public.sale_batches (sale_id, batch_id, user_id, qty) values (p_id, b.id, uid, take);
    need := need - take;
    exit when need = 0;
  end loop;
  if need > 0 then raise exception 'Stock changed while saving. Try again.'; end if;

  if p_paid > 0 then
    insert into public.payments (id, user_id, sale_id, amount, at_sale) values (gen_random_uuid(), uid, p_id, p_paid, true);
  end if;
end $$;

create function public.record_payment(p_id uuid, p_sale_id uuid, p_amount numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.begin_write();
  owed numeric;
begin
  if exists (select 1 from public.payments where id = p_id and user_id = uid) then return; end if;
  select balance into owed from public.v_sales where id = p_sale_id and user_id = uid and voided_at is null;
  if not found then raise exception 'This sale was undone.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount.'; end if;
  if p_amount > owed then raise exception 'Only % is owed on this sale.', owed; end if;
  insert into public.payments (id, user_id, sale_id, amount) values (p_id, uid, p_sale_id, p_amount);
end $$;

create function public.record_fund_move(p_id uuid, p_kind text, p_amount numeric, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.begin_write();
  funds record;
begin
  if exists (select 1 from public.fund_moves where id = p_id and user_id = uid) then return; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount.'; end if;
  select capital, profit into funds from public.v_summary;
  if p_kind = 'capital_out' and p_amount > funds.capital then raise exception 'Puhunan is only %.', funds.capital; end if;
  if p_kind = 'profit_out' and p_amount > funds.profit then raise exception 'Tubo is only %.', funds.profit; end if;
  insert into public.fund_moves (id, user_id, kind, amount, note)
  values (p_id, uid, p_kind, p_amount, nullif(btrim(p_note), ''));
end $$;

-- Undo. Funds may go below zero here on purpose: if the money was already spent, he needs to see the gap.
create function public.void_entry(p_kind text, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.begin_write();
  pid uuid;
begin
  if p_kind = 'sale' then
    update public.sales set voided_at = now() where id = p_id and user_id = uid and voided_at is null returning product_id into pid;
    if pid is not null then -- the stock is back, so its flavor must be visible again
      begin
        update public.brands set archived_at = null
        where archived_at is not null and id = (select brand_id from public.products where id = pid);
        update public.products set archived_at = null where archived_at is not null and id = pid;
      exception when unique_violation then
        raise exception 'This flavor was removed and its name is used again. Rename the new one first.';
      end;
    end if;
  elsif p_kind = 'payment' then
    if exists (select 1 from public.payments where id = p_id and user_id = uid and at_sale) then
      raise exception 'This payment is part of a sale. Undo the sale instead.';
    end if;
    update public.payments set voided_at = now() where id = p_id and user_id = uid and voided_at is null;
  elsif p_kind = 'restock' then
    if exists (select 1 from public.v_batches where user_id = uid and restock_id = p_id and remaining < qty) then
      raise exception 'Some of this restock is already sold. Undo those sales first.';
    end if;
    update public.restocks set voided_at = now() where id = p_id and user_id = uid and voided_at is null;
  elsif p_kind = 'fund' then
    update public.fund_moves set voided_at = now() where id = p_id and user_id = uid and voided_at is null;
  else
    raise exception 'Unknown entry type.';
  end if;
end $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('begin_write','save_brand','save_product','archive_product','archive_brand','record_restock',
                      'record_sale','record_payment','record_fund_move','void_entry') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text not like '%begin_write%' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
