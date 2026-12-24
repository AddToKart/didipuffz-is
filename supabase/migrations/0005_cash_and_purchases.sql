begin;

alter table public.restocks
  add column pickup_cost numeric(12,2) not null default 0 check (pickup_cost >= 0),
  add column pickup_note text;
alter table public.removals
  add column personal_use boolean not null default false;
alter table public.fund_moves
  add column cash_count_id uuid;
alter table public.batches add column supplier_cost numeric(10,2) check (supplier_cost >= 0);

-- Keep supplier prices separate from pickup costs. Divide the pickup cost
-- equally per unit, assigning the leftover centavos to the first units.
create function public.record_purchase(
  p_id uuid, p_items jsonb, p_from_capital numeric, p_from_profit numeric,
  p_new_money numeric, p_pickup_cost numeric, p_pickup_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.begin_write();
  units bigint;
  extra numeric;
  remainder bigint;
  line record;
  bumped int;
  landed jsonb := '[]'::jsonb;
begin
  if exists (select 1 from public.restocks where id = p_id and user_id = uid) then return; end if;
  if p_pickup_cost is null or p_pickup_cost < 0 or round(p_pickup_cost, 2) <> p_pickup_cost then
    raise exception 'Enter a valid pickup expense.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_items) as i(product_id uuid, qty int, unit_cost numeric)
    where i.qty is null or i.qty <= 0 or i.unit_cost is null or i.unit_cost < 0 or round(i.unit_cost, 2) <> i.unit_cost
      or not exists (
        select 1 from public.products p join public.brands b on b.id = p.brand_id
        where p.id = i.product_id and p.user_id = uid and p.archived_at is null and b.archived_at is null
      )
  ) then raise exception 'Check the quantities, costs and flavors in this purchase.'; end if;

  if exists (select 1 from jsonb_to_recordset(p_items) as i(product_id uuid)
             group by product_id having count(*) > 1) then
    raise exception 'Use one line per flavor.';
  end if;
  select sum(qty) into units from jsonb_to_recordset(p_items) as i(qty int);
  if coalesce(units, 0) = 0 then raise exception 'Add at least one item.'; end if;
  extra := div(p_pickup_cost * 100, units) / 100;
  remainder := mod(p_pickup_cost * 100, units);
  for line in select * from jsonb_to_recordset(p_items) as i(product_id uuid, qty int, unit_cost numeric)
              order by product_id, unit_cost, qty loop
    bumped := least(remainder, line.qty);
    remainder := remainder - bumped;
    if bumped > 0 then
      landed := landed || jsonb_build_object('product_id', line.product_id, 'qty', bumped,
        'unit_cost', line.unit_cost + extra + 0.01, 'supplier_cost', line.unit_cost);
    end if;
    if bumped < line.qty then
      landed := landed || jsonb_build_object('product_id', line.product_id, 'qty', line.qty - bumped,
        'unit_cost', line.unit_cost + extra, 'supplier_cost', line.unit_cost);
    end if;
  end loop;

  -- Save the supplier cost alongside each landed cost without changing the
  -- existing atomic stock and funding checks in record_restock.
  perform public.record_restock(p_id, landed, p_from_capital, p_from_profit, p_new_money, false);
  update public.restocks set pickup_cost = p_pickup_cost, pickup_note = nullif(btrim(p_pickup_note), '')
  where id = p_id and user_id = uid;
  update public.batches b set supplier_cost = i.supplier_cost
  from jsonb_to_recordset(landed) as i(product_id uuid, unit_cost numeric, supplier_cost numeric)
  where b.restock_id = p_id and b.user_id = uid and b.product_id = i.product_id and b.unit_cost = i.unit_cost;
end $$;

create function public.record_personal_use(p_id uuid, p_product uuid, p_qty int, p_expected_cost numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.begin_write();
  available int;
  remaining_qty int := p_qty;
  take int;
  actual_cost numeric := 0;
  batch record;
begin
  if exists (select 1 from public.removals where id = p_id and user_id = uid) then return; end if;
  select on_hand into available from public.v_products where id = p_product and user_id = uid;
  if p_qty is null or p_qty <= 0 then raise exception 'Enter a quantity above zero.'; end if;
  if available is null or available < p_qty then raise exception 'Available stock changed. Refresh and try again.'; end if;
  insert into public.removals (id, user_id, personal_use) values (p_id, uid, true);
  for batch in select id, remaining, unit_cost from public.v_batches
    where user_id = uid and product_id = p_product and remaining > 0 order by seq loop
    take := least(remaining_qty, batch.remaining);
    insert into public.removal_items (removal_id, batch_id, user_id, qty) values (p_id, batch.id, uid, take);
    actual_cost := actual_cost + take * batch.unit_cost;
    remaining_qty := remaining_qty - take;
    exit when remaining_qty = 0;
  end loop;
  if remaining_qty <> 0 or actual_cost is distinct from p_expected_cost then
    raise exception 'Stock cost changed. Refresh and check the cost before saving.';
  end if;
end $$;

create function public.reconcile_cash(
  p_id uuid, p_expected_capital numeric, p_expected_profit numeric,
  p_counted numeric, p_capital numeric, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.begin_write();
  funds record;
  capital_change numeric;
  profit_change numeric;
  profit_id uuid;
begin
  if exists (select 1 from public.fund_moves where id = p_id and user_id = uid) then return; end if;
  if p_counted is null or p_capital is null or p_capital < 0 or p_counted < p_capital
     or p_counted <> round(p_counted, 2) or p_capital <> round(p_capital, 2) then
    raise exception 'Check the counted cash and its puhunan share.';
  end if;
  if nullif(btrim(p_note), '') is null then raise exception 'Add a reason for the cash check.'; end if;
  select capital, profit into funds from public.v_summary;
  if funds.capital is distinct from p_expected_capital or funds.profit is distinct from p_expected_profit then
    raise exception 'Cash changed while this form was open. Refresh and count again.';
  end if;
  capital_change := p_capital - funds.capital;
  profit_change := p_counted - p_capital - funds.profit;
  if capital_change = 0 and profit_change = 0 then return; end if;
  if capital_change <> 0 then
    perform public.record_fund_move(p_id,
      case when capital_change > 0 then 'capital_in' else 'capital_out' end,
      abs(capital_change), p_note);
  end if;
  if profit_change <> 0 then
    profit_id := case when capital_change = 0 then p_id else gen_random_uuid() end;
    perform public.record_fund_move(profit_id,
      case when profit_change > 0 then 'profit_in' else 'profit_out' end,
      abs(profit_change), p_note);
  end if;
  update public.fund_moves set cash_count_id = p_id
  where user_id = uid and (id = p_id or id = profit_id);
end $$;

revoke all on function public.record_purchase(uuid,jsonb,numeric,numeric,numeric,numeric,text),
  public.record_personal_use(uuid,uuid,int,numeric),
  public.reconcile_cash(uuid,numeric,numeric,numeric,numeric,text) from public,anon,authenticated;
grant execute on function public.record_purchase(uuid,jsonb,numeric,numeric,numeric,numeric,text),
  public.record_personal_use(uuid,uuid,int,numeric),
  public.reconcile_cash(uuid,numeric,numeric,numeric,numeric,text) to authenticated;

create or replace view public.v_products with (security_invoker = true) as
select p.id, p.user_id, p.brand_id, p.name,
       p.suggested_price as own_price,
       coalesce(p.suggested_price, br.suggested_price) as price,
       coalesce(st.on_hand, 0)::int - (select coalesce(sum(qty),0)::int from public.holds where product_id=p.id and not released) as on_hand,
       coalesce(st.value, 0)::numeric as stock_value,
       (select coalesce(raw.supplier_cost,b.unit_cost) from public.v_batches b join public.batches raw on raw.id=b.id where b.product_id = p.id order by b.seq desc limit 1) as last_cost,
       coalesce((select sum(s.qty) from public.sales s where s.product_id = p.id and s.voided_at is null), 0)::int as sold
from public.products p
join public.brands br on br.id = p.brand_id
left join lateral (
  select sum(b.remaining) as on_hand, sum(b.remaining * b.unit_cost) as value
  from public.v_batches b where b.product_id = p.id
) st on true
where p.archived_at is null and br.archived_at is null;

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
       concat_ws(', ',b.brands,case when not r.is_opening then 'Puhunan ₱'||r.from_capital||', tubo ₱'||r.from_profit||', personal ₱'||r.new_money end, case when r.pickup_cost > 0 then concat_ws(' · ', 'Pickup expense ₱'||r.pickup_cost, r.pickup_note) end), -(r.from_capital+r.from_profit), null, null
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
from public.fund_moves where cash_count_id is null
union all
select 'fund', cash_count_id, min(created_at), max(voided_at), 'Cash count adjustment',
       concat_ws(' · ', max(note),
         'Cash puhunan change ₱'||sum(case kind when 'capital_in' then amount when 'capital_out' then -amount else 0 end),
         'Cash tubo change ₱'||sum(case kind when 'profit_in' then amount when 'profit_out' then -amount else 0 end)),
       sum(case when kind in ('capital_in', 'profit_in') then amount else -amount end), null, null
from public.fund_moves where cash_count_id is not null
group by cash_count_id
union all
select 'removal', r.id, r.created_at, r.voided_at,
       (case when r.personal_use then 'Personal use, ' else 'Removed stock, ' end) || i.qty || case when i.qty = 1 then ' item' else ' items' end,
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
    update public.fund_moves set voided_at = now() where (id = p_id or cash_count_id = p_id) and user_id = uid and voided_at is null;
  else
    raise exception 'Unknown entry type.';
  end if;
end $$;

commit;
