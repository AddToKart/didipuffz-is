import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { demo, demoRequest as local, supabaseUrl as url, supabaseKey as key } from './backend'
import type { StockShare } from './stock-share'

export { demo }
export const configured = !demo && Boolean(url && key)

/** Auth endpoints that supabase-js has no method for. */
export const authUrl = (path: string) => `${url}/auth/v1/${path}?apikey=${encodeURIComponent(key!)}`
export const supabase = (configured ? createClient(url!, key!) : null) as SupabaseClient

export interface Brand {
  id: string
  name: string
  suggested_price: number
}
export interface Product {
  id: string
  brand_id: string
  name: string
  own_price: number | null
  price: number
  on_hand: number
  stock_value: number
  last_cost: number | null
  sold: number
}
export interface Batch {
  product_id: string
  remaining: number
  unit_cost: number
}
export interface Unpaid {
  id: string
  created_at: string
  brand: string
  product: string
  qty: number
  buyer: string
  total: number
  cost: number
  paid: number
  balance: number
}
export interface Summary {
  capital: number
  profit: number
  owed: number
  stock_value: number
  stock_qty: number
  month_qty: number
  month_total: number
  month_profit: number
  month_discount: number
}
export type EntryKind = 'sale' | 'payment' | 'restock' | 'fund' | 'removal'
export interface Activity {
  period: string
  collected_profit: number
  sales_total: number
  cost_sold: number
  discounts: number
  units_sold: number
  units_in: number
  purchase_cost: number
  kind: EntryKind
  id: string
  created_at: string
  voided_at: string | null
  title: string
  detail: string | null
  amount: number
  profit: number | null
  balance: number | null
}
/** One flavor on one sale. Undone sales and old debts from before the app are left out. */
export interface ItemSale {
  created_at: string
  product: string
  brand: string
  qty: number
}
export type FundKind = 'capital_in' | 'capital_out' | 'profit_in' | 'profit_out'

export interface Hold {
  id: string
  product_id: string
  qty: number
  buyer: string
}
export interface Snapshot {
  holds: Hold[]
  setup: boolean
  brands: Brand[]
  products: Product[]
  batches: Batch[]
  unpaid: Unpaid[]
  buyers: string[]
  summary: Summary
}

/** Messages raised by our own SQL functions are written for him. Everything else gets a plain explanation. */
function toError(e: { message: string; code?: string }) {
  if (e.code === 'P0001') return new Error(e.message)
  console.error(e)
  if (/fetch|network|load failed/i.test(e.message)) {
    return new Error('No connection. Check your internet and try again. It will not be recorded twice.')
  }
  if (e.code === 'PGRST301' || e.code === 'PGRST303')
    return new Error('Your login expired. Log out and log in again.')
  return new Error(`Could not finish: ${e.message}`)
}

const PAGE = 1000 // Supabase returns at most 1000 rows per request

async function all<T>(table: string, columns: string, narrow: (q: any) => any): Promise<T[]> {
  const rows: T[] = []
  for (;;) {
    const { data, error } = await narrow(supabase.from(table).select(columns)).range(
      rows.length,
      rows.length + PAGE - 1,
    )
    if (error) throw toError(error)
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

export async function loadSnapshot(): Promise<Snapshot> {
  if (demo) return local<Snapshot>('snapshot')
  const [brands, products, batches, unpaid, customers, summary, holds, setup] = await Promise.all([
    all<Brand>('brands', 'id,name,suggested_price', (q) =>
      q.is('archived_at', null).order('created_at').order('id'),
    ),
    all<Product>('v_products', 'id,brand_id,name,own_price,price,on_hand,stock_value,last_cost,sold', (q) =>
      q.order('name').order('id'),
    ),
    all<Batch>('v_batches', 'product_id,remaining,unit_cost', (q) => q.gt('remaining', 0).order('seq')),
    all<Unpaid>('v_sales', 'id,created_at,brand,product,qty,buyer,total,cost,paid,balance', (q) =>
      q.is('voided_at', null).gt('balance', 0).order('created_at').order('id'),
    ),
    all<{ name: string }>('customers', 'name', (q) => q.order('name')),
    supabase.from('v_summary').select('*').single(),
    all<Hold>('holds', 'id,product_id,buyer,qty', (q) => q.is('released', false).order('id')),
    supabase.from('shop_setup').select('finished').limit(1),
  ])
  if (summary.error) throw toError(summary.error)
  if (setup.error) throw toError(setup.error)
  return {
    holds,
    setup: !setup.data?.[0]?.finished,
    brands,
    products,
    batches,
    unpaid,
    buyers: customers.map((c) => c.name),
    summary: summary.data as Summary,
  }
}

export async function loadActivity(): Promise<Activity[]> {
  return demo
    ? local<Activity[]>('activity', { limit: null })
    : all<Activity>('v_activity', '*', (q) =>
        q.order('created_at', { ascending: false }).order('id').order('kind'),
      )
}

export async function loadItems(): Promise<ItemSale[]> {
  if (demo) return local<ItemSale[]>('items')
  const [sales, products, brands] = await Promise.all([
    all<{ created_at: string; product_id: string; qty: number }>('sales', 'created_at,product_id,qty', (q) =>
      q.is('voided_at', null).is('opening_cost', null).order('created_at').order('id'),
    ),
    all<{ id: string; name: string; brand_id: string }>('products', 'id,name,brand_id', (q) => q.order('id')),
    all<{ id: string; name: string }>('brands', 'id,name', (q) => q.order('id')),
  ])
  const brandName = new Map(brands.map((b) => [b.id, b.name]))
  const product = new Map(products.map((p) => [p.id, { product: p.name, brand: brandName.get(p.brand_id) ?? '' }]))
  return sales.flatMap((s) => {
    const p = product.get(s.product_id)
    return p ? [{ created_at: s.created_at, qty: s.qty, ...p }] : []
  })
}

async function call(fn: string, args: Record<string, unknown>) {
  if (demo) return local<void>(fn, args)
  const { error } = await supabase.rpc(fn, args)
  if (error) throw toError(error)
}

export async function getStockShare(): Promise<StockShare | null> {
  if (demo) return local<StockShare | null>('get_stock_share')
  const { data, error } = await supabase.rpc('get_stock_share')
  if (error) throw toError(error)
  return data
}

export async function publishStockShare(title: string): Promise<StockShare> {
  if (demo) return local<StockShare>('publish_stock_share', { p_title: title })
  const { data, error } = await supabase.rpc('publish_stock_share', { p_title: title })
  if (error) throw toError(error)
  return data
}

export const unpublishStockShare = () => call('unpublish_stock_share', {})

export const saveBrand = (id: string, name: string, price: number, flavors: string[]) =>
  call('save_brand', { p_id: id, p_name: name, p_price: price, p_flavors: flavors })
export const saveProduct = (id: string, name: string, price: number | null) =>
  call('save_product', { p_id: id, p_name: name, p_price: price })
/** `stock` is the number of leftover items he agreed to remove with it. */
export const archiveProduct = (id: string, stock: number) => call('archive_product', { p_id: id, p_stock: stock })
export const archiveBrand = (id: string, stock: number) => call('archive_brand', { p_id: id, p_stock: stock })
export const checkout = (
  id: string,
  items: { product_id: string; qty: number; price: number; discount: number }[],
  paid: number,
  buyer: string,
  hold?: string,
) => call('checkout', { p_id: id, p_items: items, p_paid: paid, p_buyer: buyer, p_hold: hold ?? null })
export const reserve = (id: string, product: string, qty: number, buyer: string) =>
  call('reserve_stock', { p_id: id, p_product: product, p_qty: qty, p_buyer: buyer })
export const release = (id: string) => call('release_stock', { p_id: id })
export const collect = (id: string, sales: Unpaid[], amount: number) =>
  call('collect_payment', { p_id: id, p_sales: sales.map((s) => s.id), p_amount: amount })
export const setupShop = (
  action: 'finish' | 'cash' | 'debt',
  id: string,
  amount = 0,
  capital = 0,
  buyer = '',
) => call('setup_shop', { p_action: action, p_id: id, p_amount: amount, p_capital: capital, p_buyer: buyer })
export const recordRestock = (r: {
  id: string
  items: { product_id: string; qty: number; unit_cost: number }[]
  fromCapital: number
  fromProfit: number
  newMoney: number
  opening: boolean
  pickupCost: number
  pickupNote: string
}) =>
  call(r.opening ? 'record_restock' : 'record_purchase', {
    p_id: r.id,
    p_items: r.items,
    p_from_capital: r.fromCapital,
    p_from_profit: r.fromProfit,
    p_new_money: r.newMoney,
    ...(r.opening ? { p_opening: true } : { p_pickup_cost: r.pickupCost, p_pickup_note: r.pickupNote }),
  })
export const recordPersonalUse = (id: string, product: string, qty: number, cost: number) =>
  call('record_personal_use', { p_id: id, p_product: product, p_qty: qty, p_expected_cost: cost })
export const reconcileCash = (id: string, expected: Summary, counted: number, capital: number, note: string) =>
  call('reconcile_cash', { p_id: id, p_expected_capital: expected.capital, p_expected_profit: expected.profit,
    p_counted: counted, p_capital: capital, p_note: note })
export const recordFundMove = (id: string, kind: FundKind, amount: number, note: string) =>
  call('record_fund_move', { p_id: id, p_kind: kind, p_amount: amount, p_note: note })
export const voidEntry = (kind: EntryKind, id: string) => call('void_entry', { p_kind: kind, p_id: id })
