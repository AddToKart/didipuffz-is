begin;

-- Validate before numeric column rounding. Independent rounding of funding
-- sources can otherwise change the total by a centavo.
create function public.is_money(p_amount numeric, p_max numeric default 9999999999.99)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_amount between 0 and p_max and p_amount = round(p_amount, 2), false)
$$;
revoke all on function public.is_money(numeric, numeric) from public, anon, authenticated;

create or replace function public.record_restock(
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

  if not (
    public.is_money(p_from_capital) and public.is_money(p_from_profit) and public.is_money(p_new_money)
  ) or exists (
    select 1 from jsonb_to_recordset(p_items) as i(unit_cost numeric)
    where not public.is_money(i.unit_cost, 99999999.99)
  ) then
    raise exception 'Enter valid purchase amounts with at most two decimal places.';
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

create or replace function public.record_sale(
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

  if not (public.is_money(p_unit_price, 99999999.99) and public.is_money(p_paid)) then
    raise exception 'Enter valid sale and payment amounts with at most two decimal places.';
  end if;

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

create or replace function public.record_payment(p_id uuid, p_sale_id uuid, p_amount numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.begin_write();
  owed numeric;
begin
  if exists (select 1 from public.payments where id = p_id and user_id = uid) then return; end if;
  select balance into owed from public.v_sales where id = p_sale_id and user_id = uid and voided_at is null;
  if not found then raise exception 'This sale was undone.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount.'; end if;
  if not public.is_money(p_amount) then
    raise exception 'Enter a valid payment with at most two decimal places.';
  end if;
  if p_amount > owed then raise exception 'Only % is owed on this sale.', owed; end if;
  insert into public.payments (id, user_id, sale_id, amount) values (p_id, uid, p_sale_id, p_amount);
end $$;

create or replace function public.record_fund_move(p_id uuid, p_kind text, p_amount numeric, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.begin_write();
  funds record;
begin
  if exists (select 1 from public.fund_moves where id = p_id and user_id = uid) then return; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount.'; end if;
  if not public.is_money(p_amount) then
    raise exception 'Enter a valid cash amount with at most two decimal places.';
  end if;
  select capital, profit into funds from public.v_summary;
  if p_kind = 'capital_out' and p_amount > funds.capital then raise exception 'Puhunan is only %.', funds.capital; end if;
  if p_kind = 'profit_out' and p_amount > funds.profit then raise exception 'Tubo is only %.', funds.profit; end if;
  insert into public.fund_moves (id, user_id, kind, amount, note)
  values (p_id, uid, p_kind, p_amount, nullif(btrim(p_note), ''));
end $$;

create or replace function public.setup_shop(p_action text,p_id uuid,p_amount numeric,p_capital numeric,p_buyer text)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=public.begin_write(); cid uuid;
begin
 if p_action='finish' then
   insert into public.shop_setup values(u,true) on conflict(user_id) do update set finished=true;
   return;
 end if;
 if exists(select from public.shop_setup where user_id=u and finished) then raise exception 'Setup already finished.'; end if;
 if p_amount is null or p_capital is null or p_capital<0 or p_amount<0 then raise exception 'Check starting amounts.'; end if;
 if not (public.is_money(p_amount, case when p_action = 'debt' then 99999999.99 else 9999999999.99 end) and public.is_money(p_capital)) then
   raise exception 'Enter valid opening amounts with at most two decimal places.';
 end if;
 if p_action='cash' then
   if exists(select from public.fund_moves where user_id=u and id=p_id) then return; end if;
   if exists(select from public.fund_moves where user_id=u and voided_at is null) then raise exception 'Cash already recorded.'; end if;
   if p_capital>0 then perform public.record_fund_move(p_id,'capital_in',p_capital,'Opening cash'); end if;
   if p_amount>0 then perform public.record_fund_move(case when p_capital>0 then gen_random_uuid() else p_id end,'profit_in',p_amount,'Opening cash'); end if;
 elsif p_action='debt' then
   if exists(select from public.sales where user_id=u and id=p_id) then return; end if;
   if coalesce(btrim(p_buyer),'')='' or p_amount<=0 or p_capital>p_amount then raise exception 'Check buyer and remaining puhunan.'; end if;
   insert into public.customers(user_id,name) values(u,btrim(p_buyer)) on conflict do nothing;
   select id into cid from public.customers where user_id=u and lower(name)=lower(btrim(p_buyer));
   insert into public.sales(id,user_id,customer_id,qty,list_price,unit_price,opening_cost)
    values(p_id,u,cid,1,p_amount,p_amount,p_capital);
 else raise exception 'Unknown setup step.'; end if;
end $$;

commit;
