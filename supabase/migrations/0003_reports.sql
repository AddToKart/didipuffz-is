begin;

-- Keep the original log and its undo identifiers. Attribute cash profit only
-- to the part of each payment above the remaining FIFO cost of the receipt.
alter view public.v_activity rename to v_cash_log;
create view public.v_activity with (security_invoker=true) as
with running as (
  select p.id,p.sale_id,p.at_sale,p.amount,s.cost,
    sum(p.amount) over (partition by p.sale_id order by p.created_at,p.at_sale desc,p.id
                        rows unbounded preceding) paid
  from public.payments p join public.v_sales s on s.id=p.sale_id
  where p.voided_at is null and s.voided_at is null
), earned as (
  select case when at_sale then sale_id else id end id,
    case when at_sale then 'sale' else 'payment' end kind,
    greatest(paid-cost,0)-greatest(paid-amount-cost,0) tubo
  from running
), purchases as (
  select r.id,sum(b.qty)::int units,sum(b.qty*b.unit_cost) expense
  from public.restocks r join public.batches b on b.restock_id=r.id
  where not r.is_opening group by r.id
)
select l.*,
  to_char(l.created_at at time zone 'Asia/Manila','YYYY-MM') as period,
  coalesce(e.tubo,0) collected_profit,
  coalesce(s.qty,0) units_sold,coalesce(s.total,0) sales_total,
  coalesce(s.cost,0) cost_sold,coalesce(s.discount,0) discounts,
  coalesce(r.units,0) units_in,coalesce(r.expense,0) purchase_cost
from public.v_cash_log l
left join earned e on e.id=l.id and e.kind=l.kind
left join public.v_sales s on l.kind='sale' and s.id=l.id and not s.opening
left join purchases r on l.kind='restock' and r.id=l.id;

revoke all on public.v_activity from public,anon,authenticated;
grant select on public.v_activity to authenticated;
commit;
