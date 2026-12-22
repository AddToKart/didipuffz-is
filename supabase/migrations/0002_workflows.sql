begin;
create table public.holds (
 id uuid primary key, user_id uuid not null references auth.users on delete cascade,
 product_id uuid not null references public.products, buyer text not null check (btrim(buyer)<>''),
 qty int not null check(qty>0), released boolean not null default false
);
create table public.shop_setup (
 user_id uuid primary key references auth.users on delete cascade,
 finished boolean not null default false
);
insert into public.shop_setup select distinct user_id,true from public.brands
 union select distinct user_id,true from public.fund_moves;
alter table public.holds enable row level security;
alter table public.shop_setup enable row level security;
create policy own on public.holds for select to authenticated using(user_id=auth.uid());
create policy own on public.shop_setup for select to authenticated using(user_id=auth.uid());
revoke all on public.holds,public.shop_setup from anon,authenticated;
grant select on public.holds,public.shop_setup to authenticated;

alter table public.sales alter column product_id drop not null,
 add column opening_cost numeric(12,2) check(opening_cost>=0),
 add column receipt uuid,
 add column extra_discount numeric(12,2) not null default 0 check(extra_discount>=0);
create index sales_receipt on public.sales(receipt);
alter table public.payments add column collection uuid;

-- A receipt owns its line items and all payments reference the first line.
create or replace view public.v_sales with (security_invoker=true) as
with lines as (
 select s.*,coalesce(s.receipt,s.id) ticket, p.name product, br.name brand,
 coalesce(s.opening_cost,(select sum(sb.qty*b.unit_cost) from public.sale_batches sb
 join public.batches b on b.id=sb.batch_id where sb.sale_id=s.id),0) cost
 from public.sales s left join public.products p on p.id=s.product_id
 left join public.brands br on br.id=p.brand_id
), grouped as (
 select ticket,sum(qty)::int qty,sum(unit_price*qty-extra_discount) total,sum(cost) cost,
 sum(greatest((list_price-unit_price)*qty+extra_discount,0)) discount,
 string_agg(brand||' '||product||' ×'||qty,', ' order by brand,product) items,
 count(*) n from lines group by ticket
)
select s.id,s.user_id,s.created_at,s.voided_at,g.qty,s.unit_price,s.list_price,
 case when s.product_id is null then 'Opening balance' when g.n>1 then g.items else s.product end product,
 case when g.n>1 or s.product_id is null then '' else s.brand end brand,c.name buyer,
 g.total,g.cost,y.paid,g.total-y.paid balance,g.total-g.cost profit,
 least(y.paid,g.cost) capital_back,greatest(y.paid-g.cost,0) profit_in,g.discount,
 s.opening_cost is not null as opening
from lines s join grouped g on g.ticket=s.id
left join public.customers c on c.id=s.customer_id
cross join lateral (select coalesce(sum(amount),0) paid from public.payments
 where sale_id=s.id and voided_at is null) y;

create or replace view public.v_products with (security_invoker = true) as
select p.id, p.user_id, p.brand_id, p.name,
       p.suggested_price as own_price,
       coalesce(p.suggested_price, br.suggested_price) as price,
       coalesce(st.on_hand, 0)::int - (select coalesce(sum(qty),0)::int from public.holds where product_id=p.id and not released) as on_hand,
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

create or replace view public.v_summary with (security_invoker = true) as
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
  where not opening and created_at >= date_trunc('month', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'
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

create or replace view public.v_activity with (security_invoker = true) as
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
from public.fund_moves;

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
      raise exception 'Some of this restock is already sold. Undo those sales first.';
    end if;
    update public.restocks set voided_at = now() where id = p_id and user_id = uid and voided_at is null;
    if exists(select from public.v_products where user_id=uid and on_hand<0) then raise exception 'Release the reservations on this stock first.'; end if;
  elsif p_kind = 'fund' then
    update public.fund_moves set voided_at = now() where id = p_id and user_id = uid and voided_at is null;
  else
    raise exception 'Unknown entry type.';
  end if;
end $$;


create function public.reserve_stock(p_id uuid,p_product uuid,p_qty int,p_buyer text)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=public.begin_write();
begin
 if exists(select from public.holds where user_id=u and id=p_id) then return; end if;
 if not exists(select from public.v_products where user_id=u and id=p_product and on_hand>=p_qty)
 then raise exception 'Not enough available stock.'; end if;
 insert into public.holds values(p_id,u,p_product,btrim(p_buyer),p_qty,false);
end $$;

create function public.release_stock(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=public.begin_write();
begin
 update public.holds set released=true where user_id=u and id=p_id;
end $$;

create function public.checkout(p_id uuid,p_items jsonb,p_paid numeric,p_buyer text,p_hold uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=public.begin_write(); line record; sid uuid:=p_id; total numeric:=0; h public.holds;
begin
 if exists(select from public.sales where user_id=u and id=p_id) then return; end if;
 if p_hold is not null then
   update public.holds set released=true where user_id=u and id=p_hold and not released returning * into h;
   if not found then raise exception 'Reservation already closed.'; end if;
 end if;
 for line in select * from jsonb_to_recordset(p_items) as x(product_id uuid,qty int,price numeric,discount numeric) loop
   if line.discount is null or line.discount<0 or line.discount>line.qty*line.price or
      round(line.price,2)<>line.price or round(line.discount,2)<>line.discount then raise exception 'Check the discount.'; end if;
   if h.product_id=line.product_id and line.qty>=h.qty then h.product_id:=null; end if;
   -- Reuse FIFO and stock validation. Replace temporary full payments before commit.
   perform public.record_sale(sid,line.product_id,line.qty,line.price,line.price*line.qty,p_buyer);
   delete from public.payments where user_id=u and sale_id=sid and at_sale;
   update public.sales set receipt=p_id,extra_discount=line.discount where id=sid and user_id=u;
   total:=total+line.price*line.qty-line.discount;
   sid:=gen_random_uuid();
 end loop;
 if sid=p_id or h.product_id is not null then raise exception 'Check the items in this sale.'; end if;
 if p_paid is null or p_paid<0 or p_paid>total or round(p_paid,2)<>p_paid then raise exception 'Check the payment.'; end if;
 if p_paid<total and coalesce(btrim(p_buyer),'')='' then raise exception 'Enter a buyer for utang.'; end if;
 if p_paid>0 then insert into public.payments(id,user_id,sale_id,amount,at_sale) values(gen_random_uuid(),u,p_id,p_paid,true); end if;
end $$;

create function public.collect_payment(p_id uuid,p_sales uuid[],p_amount numeric)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=public.begin_write(); s record; customer text; remaining numeric:=p_amount; portion numeric; pid uuid:=p_id;
begin
 if exists(select from public.payments where user_id=u and id=p_id) then return; end if;
 if remaining is null or remaining<=0 or round(remaining,2)<>remaining then raise exception 'Enter a payment.'; end if;
 for s in select * from public.v_sales where user_id=u and id=any(p_sales) and voided_at is null and balance>0 order by created_at,id loop
   if customer is not null and customer<>s.buyer then raise exception 'Choose one customer.'; end if;
   customer:=s.buyer;
   portion:=least(remaining,s.balance);
   insert into public.payments(id,user_id,sale_id,amount,collection) values(pid,u,s.id,portion,p_id);
   remaining:=remaining-portion;
   exit when remaining=0;
   pid:=gen_random_uuid();
 end loop;
 if remaining<>0 then raise exception 'Balance changed. Refresh and check the payment.'; end if;
end $$;

create function public.setup_shop(p_action text,p_id uuid,p_amount numeric,p_capital numeric,p_buyer text)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=public.begin_write(); cid uuid;
begin
 if p_action='finish' then
   insert into public.shop_setup values(u,true) on conflict(user_id) do update set finished=true;
   return;
 end if;
 if exists(select from public.shop_setup where user_id=u and finished) then raise exception 'Setup already finished.'; end if;
 if p_amount is null or p_capital is null or p_capital<0 or p_amount<0 then raise exception 'Check starting amounts.'; end if;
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

do $$
declare f regprocedure;
begin
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace
 and proname in ('checkout','reserve_stock','release_stock','collect_payment','setup_shop') loop
   execute format('revoke all on function %s from public,anon',f);
   execute format('grant execute on function %s to authenticated',f);
 end loop;
end $$;
commit;
