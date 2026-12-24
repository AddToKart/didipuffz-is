import { randomUUID as id } from 'node:crypto'
import { existsSync } from 'node:fs'
import { beforeEach, describe, expect, test } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, createDb, sqlFile } from './db'

let db: PGlite
let q: ReturnType<typeof as>
const me = id()

beforeEach(async () => {
  db = await createDb()
  await db.query('insert into auth.users values ($1)', [me])
  q = as(db, me)
})

async function brand(name = 'MAC', price = 250, flavors = ['Mango']) {
  const b = id()
  await q('select save_brand($1,$2,$3,$4)', [b, name, price, flavors])
  return {
    b,
    products: (await q('select * from v_products where brand_id=$1 order by name', [b])).map(
      (p) => p.id as string,
    ),
  }
}
const restock = (
  rid: string,
  product: string,
  qty: number,
  cost: number,
  money: [number, number, number],
  opening = false,
) =>
  q('select record_restock($1,$2::jsonb,$3,$4,$5,$6)', [
    rid,
    JSON.stringify([{ product_id: product, qty, unit_cost: cost }]),
    ...money,
    opening,
  ])
const sell = (
  sid: string,
  product: string,
  qty: number,
  price: number,
  paid: number,
  buyer: string | null = null,
) => q('select record_sale($1,$2,$3,$4,$5,$6)', [sid, product, qty, price, paid, buyer])
const voidEntry = (kind: string, x: string) => q('select void_entry($1,$2)', [kind, x])
const summary = async () => {
  const [row] = await q('select * from v_summary')
  return Object.fromEntries(Object.entries(row!).map(([k, v]) => [k, Number(v)]))
}

describe('puhunan and tubo', () => {
  test('regular and discounted sales split correctly', async () => {
    const {
      products: [p],
    } = await brand()
    await restock(id(), p!, 2, 135, [0, 0, 270])
    expect(await summary()).toMatchObject({ capital: 0, profit: 0, stock_value: 270 })
    await sell(id(), p!, 1, 250, 250)
    expect(await summary()).toMatchObject({ capital: 135, profit: 115 })
    await sell(id(), p!, 1, 200, 200)
    expect(await summary()).toMatchObject({
      capital: 270,
      profit: 180,
      month_profit: 180,
      month_discount: 50,
      owed: 0,
      stock_value: 0,
    })
  })

  test('partial payment returns puhunan first, the rest later is tubo', async () => {
    const {
      products: [p],
    } = await brand()
    await restock(id(), p!, 1, 135, [0, 0, 135])
    const s = id()
    await sell(s, p!, 1, 250, 100, 'Jem')
    expect(await summary()).toMatchObject({ capital: 100, profit: 0, owed: 150 })
    await q('select record_payment($1,$2,$3)', [id(), s, 100])
    expect(await summary()).toMatchObject({ capital: 135, profit: 65, owed: 50 })
    await expect(q('select record_payment($1,$2,$3)', [id(), s, 51])).rejects.toThrow('Only 50.00 is owed')
  })

  test('selling below puhunan is allowed and shows the loss', async () => {
    const {
      products: [p],
    } = await brand()
    await restock(id(), p!, 1, 135, [0, 0, 135])
    await sell(id(), p!, 1, 100, 100)
    expect(await summary()).toMatchObject({ capital: 100, profit: 0, month_profit: -35 })
  })

  test('oldest stock is sold first, across batches, and new costs do not change old sales', async () => {
    const {
      products: [p],
    } = await brand()
    await restock(id(), p!, 2, 135, [0, 0, 270])
    await restock(id(), p!, 2, 150, [0, 0, 300])
    await sell(id(), p!, 3, 250, 750)
    const [s] = await q('select cost, profit from v_sales')
    expect(Number(s!.cost)).toBe(420)
    expect(Number(s!.profit)).toBe(330)
  })

  test('changing the suggested price leaves old sales alone', async () => {
    const {
      b,
      products: [p],
    } = await brand()
    await restock(id(), p!, 1, 135, [0, 0, 135])
    await sell(id(), p!, 1, 200, 200)
    await q('select save_brand($1,$2,$3)', [b, 'MAC', 500])
    expect(await summary()).toMatchObject({ month_discount: 50, month_total: 200 })
  })
})

describe('restock money', () => {
  test('mixes sources and refuses money he does not have or a wrong total', async () => {
    const {
      products: [p],
    } = await brand()
    await q('select record_fund_move($1,$2,$3)', [id(), 'capital_in', 500])
    await q('select record_fund_move($1,$2,$3)', [id(), 'profit_in', 100])
    await expect(restock(id(), p!, 5, 135, [675, 0, 0])).rejects.toThrow('Puhunan is only 500')
    await expect(restock(id(), p!, 5, 135, [500, 175, 0])).rejects.toThrow('Tubo is only 100')
    await expect(restock(id(), p!, 5, 135, [500, 0, 0])).rejects.toThrow('does not match')
    await restock(id(), p!, 5, 135, [500, 100, 75])
    expect(await summary()).toMatchObject({ capital: 0, profit: 0, stock_value: 675 })
    await expect(q('select record_fund_move($1,$2,$3)', [id(), 'profit_out', 1])).rejects.toThrow(
      'Tubo is only 0',
    )
  })

  test('starting stock moves no money', async () => {
    const {
      products: [p],
    } = await brand()
    await restock(id(), p!, 3, 135, [0, 0, 0], true)
    expect(await summary()).toMatchObject({ capital: 0, profit: 0, stock_value: 405, stock_qty: 3 })
  })
})

describe('mistakes', () => {
  test('saving twice with the same id records once', async () => {
    const {
      products: [p],
    } = await brand()
    const r = id(),
      s = id(),
      y = id(),
      f = id()
    for (let i = 0; i < 2; i++) await restock(r, p!, 5, 100, [0, 0, 500])
    for (let i = 0; i < 2; i++) await sell(s, p!, 1, 250, 50, 'Jem')
    for (let i = 0; i < 2; i++) await q('select record_payment($1,$2,$3)', [y, s, 10])
    for (let i = 0; i < 2; i++) await q('select record_fund_move($1,$2,$3)', [f, 'capital_in', 7])
    expect(await summary()).toMatchObject({ stock_qty: 4, owed: 190, capital: 67 })
  })

  test('cannot oversell, overpay, or leave utang without a name; failures save nothing', async () => {
    const {
      products: [p],
    } = await brand()
    await restock(id(), p!, 1, 100, [0, 0, 100])
    await expect(sell(id(), p!, 2, 250, 500)).rejects.toThrow('Only 1 left')
    await expect(sell(id(), p!, 1, 250, 300)).rejects.toThrow('more than the total')
    await expect(sell(id(), p!, 1, 250, 0, ' ')).rejects.toThrow('name')
    expect(await q('select * from sales')).toHaveLength(0)
    expect(await q('select * from customers')).toHaveLength(0)
  })

  test('undoing a sale returns stock and money, even if the flavor was removed', async () => {
    const {
      b,
      products: [p],
    } = await brand()
    const r = id(),
      s = id()
    await restock(r, p!, 1, 100, [0, 0, 100])
    await expect(q('select archive_product($1)', [p])).rejects.toThrow('still stock')
    await sell(s, p!, 1, 250, 250)
    await expect(voidEntry('restock', r)).rejects.toThrow('already sold')
    await q('select archive_product($1)', [p])
    await q('select archive_brand($1)', [b])
    await voidEntry('sale', s)
    await voidEntry('sale', s)
    expect(await summary()).toMatchObject({ capital: 0, profit: 0, stock_qty: 1, month_qty: 0 })
    expect(await q('select * from v_products')).toHaveLength(1)
    await voidEntry('restock', r)
    expect(await summary()).toMatchObject({ stock_qty: 0 })
    expect((await q('select * from v_activity')).filter((a) => !a.voided_at)).toHaveLength(0)
  })

  test('removing a flavor or brand that still has stock, and undoing it', async () => {
    const { b, products: [grapes, mango] } = await brand('MAC', 250, ['Mango', 'Grapes'])
    const r = id(), s = id()
    await q("select setup_shop('cash',$1,0,1000,'')", [id()])
    await restock(r, mango!, 3, 135, [405, 0, 0])
    await restock(id(), grapes!, 2, 100, [200, 0, 0])
    await sell(s, mango!, 1, 250, 250)
    await q('select reserve_stock($1,$2,1,$3)', [id(), mango, 'Ana'])
    const before = await summary()
    expect(before).toMatchObject({ stock_qty: 4, stock_value: 470 })

    // The number must be the one he saw, reserved items included. A refusal changes nothing.
    for (const n of [0, 1, 3]) await expect(q('select archive_product($1,$2)', [mango, n])).rejects.toThrow('still stock: 2 left')
    expect(await summary()).toEqual(before)
    expect(await q('select * from v_products')).toHaveLength(2)

    await q('select archive_product($1,2)', [mango])
    await q('select archive_product($1,2)', [mango])
    expect(await summary()).toEqual({ ...before, stock_qty: 2, stock_value: 200 })
    expect(await q('select id from holds where not released')).toHaveLength(0)
    const removed = () => q("select * from v_activity where kind='removal' order by created_at")
    expect(await removed()).toHaveLength(1)
    const [entry] = await removed()
    expect(entry).toMatchObject({ title: 'Removed stock, 2 items', detail: 'MAC Mango ×2, puhunan ₱270.00', amount: '0', collected_profit: '0', units_sold: 0 })
    await expect(voidEntry('restock', r)).rejects.toThrow('sold or removed')

    // Undoing a sale brings back only what was sold, not what was removed.
    await voidEntry('sale', s)
    expect((await q('select on_hand from v_products where id=$1', [mango]))[0]).toEqual({ on_hand: 1 })
    await voidEntry('removal', entry!.id)
    await voidEntry('removal', entry!.id)
    expect((await q('select on_hand from v_products where id=$1', [mango]))[0]).toEqual({ on_hand: 3 })

    await expect(q('select archive_brand($1)', [b])).rejects.toThrow('still stock: 5 left')
    await q('select archive_brand($1,5)', [b])
    expect(await summary()).toMatchObject({ stock_qty: 0, stock_value: 0 })
    expect(await q('select * from v_products')).toHaveLength(0)
    const brandEntry = (await removed()).find((x) => !x.voided_at)!
    expect(brandEntry.detail).toBe('MAC Grapes ×2, MAC Mango ×3, puhunan ₱605.00')
    // The name was used again: undo is refused whole.
    const again = await brand()
    await expect(voidEntry('removal', brandEntry.id)).rejects.toThrow('name is used again')
    expect(await summary()).toMatchObject({ stock_qty: 0 })
    await q('select archive_brand($1)', [again.b])
    await voidEntry('removal', brandEntry.id)
    expect(await summary()).toMatchObject({ stock_qty: 5, stock_value: 605 })
    await voidEntry('restock', r)
    expect(await summary()).toMatchObject({ stock_qty: 2, capital: 800 })
  })

  test('brands and flavors: duplicates are rejected or skipped', async () => {
    const { b } = await brand('MAC', 250, ['Mango', ' mango ', '', 'Grapes'])
    await q('select save_brand($1,$2,$3,$4)', [b, 'MAC 1500', 260, ['GRAPES', 'Lychee']])
    expect((await q('select name from v_products order by name')).map((x) => x.name)).toEqual([
      'Grapes',
      'Lychee',
      'Mango',
    ])
    await expect(brand('mac 1500')).rejects.toThrow('already have a brand')
  })
})

describe('access', () => {
  test('another account sees nothing and cannot touch my rows', async () => {
    const {
      b,
      products: [p],
    } = await brand()
    const s = id()
    await restock(id(), p!, 2, 100, [0, 0, 200])
    await sell(s, p!, 1, 250, 0, 'Jem')
    const other = id()
    await db.query('insert into auth.users values ($1)', [other])
    const o = as(db, other)
    for (const t of [
      'brands',
      'products',
      'customers',
      'restocks',
      'batches',
      'sales',
      'sale_batches',
      'payments',
      'fund_moves',
      'v_batches',
      'v_products',
      'v_sales',
      'v_activity',
    ])
      expect(await o(`select * from ${t}`), t).toHaveLength(0)
    expect(Number((await o('select * from v_summary'))[0]!.owed)).toBe(0)
    await expect(o('select save_brand($1,$2,$3)', [b, 'x', 1])).rejects.toThrow('not found')
    await expect(o('select record_sale($1,$2,1,250,250)', [id(), p])).rejects.toThrow('no longer exists')
    await expect(o('select record_payment($1,$2,1)', [id(), s])).rejects.toThrow('undone')
    await o('select void_entry($1,$2)', ['sale', s])
    expect(await summary()).toMatchObject({ owed: 250 })
  })

  test('no direct writes, and nothing at all when logged out', async () => {
    const {
      products: [p],
    } = await brand()
    await expect(q('delete from products')).rejects.toThrow('permission denied')
    await expect(q('update products set name = $1', ['x'])).rejects.toThrow('permission denied')
    const anon = as(db, null)
    await expect(anon('select * from v_products')).rejects.toThrow('permission denied')
    await expect(anon('select record_sale($1,$2,1,1,1)', [id(), p])).rejects.toThrow('permission denied')
  })
})

// The import holds real customers, so it is not in Git and this is skipped where the file is missing.
test.skipIf(!existsSync(new URL('../supabase/import_excel.sql', import.meta.url)))('Excel import matches the sheet', async () => {
  const sql = sqlFile('import_excel.sql')
  await expect(db.exec(sql)).rejects.toThrow('Fill in')
  await db.exec(sql.replaceAll('numeric := null', 'numeric := 135'))
  expect(await summary()).toMatchObject({
    stock_qty: 11,
    owed: 550,
    capital: 0,
    profit: 0,
    month_qty: 0,
    month_total: 0,
    month_discount: 0,
  })
  expect(await q('select * from v_products')).toHaveLength(32)
  expect((await q('select name from brands order by created_at')).map((x) => x.name)).toEqual([
    'MAC 1500',
    'AURVIN 1400',
    'BLACK BATT',
    'XBLACK POD FORMULA',
  ])
  const left = await q(
    `select b.name, sum(on_hand)::int n from v_products p join brands b on b.id = p.brand_id group by 1 order by 1`,
  )
  expect(left.map((x) => [x.name, x.n])).toEqual([
    ['AURVIN 1400', 0],
    ['BLACK BATT', 1],
    ['MAC 1500', 3],
    ['XBLACK POD FORMULA', 7],
  ])
  await expect(db.exec(sql.replaceAll('numeric := null', 'numeric := 135'))).rejects.toThrow(
    'already has brands',
  )
})

test('held stock, discounted basket, cash history and receipt undo', async () => {
  const {
    products: [a, b],
  } = await brand('Example', 250, ['A', 'B'])
  const rid = id(),
    hold = id(),
    ticket = id()
  await restock(rid, a!, 2, 135, [0, 0, 270])
  await restock(id(), b!, 1, 150, [0, 0, 150])
  await q("select reserve_stock($1,$2,2,'Ana')", [hold, a])
  await expect(voidEntry('restock', rid)).rejects.toThrow('reservations')
  await expect(sell(id(), a!, 1, 250, 250)).rejects.toThrow('Only')
  const basket = JSON.stringify([
    { product_id: a, qty: 2, price: 250, discount: 33.33 },
    { product_id: b, qty: 1, price: 250, discount: 16.67 },
  ])
  const checkout = (paid: number) => q("select checkout($1,$2,$3,'Ana',$4)", [ticket, basket, paid, hold])
  await expect(checkout(701)).rejects.toThrow('payment')
  expect((await q('select released from holds'))[0]!.released).toBe(false)
  await checkout(100)
  await checkout(100)
  expect(await summary()).toMatchObject({
    month_total: 700,
    month_discount: 50,
    month_qty: 3,
    stock_qty: 0,
    owed: 600,
    capital: 100,
    profit: 0,
  })
  await q('select record_payment($1,$2,600)', [id(), ticket])
  expect(await summary()).toMatchObject({ capital: 420, profit: 280 })
  expect(Number((await q('select sum(amount) n from v_activity'))[0]!.n)).toBe(700)
  await voidEntry('sale', ticket)
  expect(await summary()).toMatchObject({ stock_qty: 3, capital: 0, profit: 0, owed: 0 })
})

test('opening balances, customer payment, isolation and undo', async () => {
  const a = id(),
    b = id(),
    pid = id()
  await q("select setup_shop('cash',$1,100,500,'')", [id()])
  await q("select setup_shop('debt',$1,200,135,'Ana')", [a])
  await q("select setup_shop('debt',$1,100,50,'Ana')", [b])
  await q("select setup_shop('finish',$1,0,0,'')", [id()])
  await expect(q("select setup_shop('debt',$1,10,0,'Ana')", [id()])).rejects.toThrow('finished')
  const pay = () => q('select collect_payment($1,$2,250)', [pid, [a, b]])
  await pay()
  await pay()
  expect(await summary()).toMatchObject({ capital: 685, profit: 165, owed: 50, month_qty: 0, month_total: 0 })
  expect(await as(db, id())('select * from v_sales')).toHaveLength(0)
  await voidEntry('payment', pid)
  expect(await summary()).toMatchObject({ capital: 500, profit: 100, owed: 300 })
})
test('monthly reports separate cash profit by Manila payment date and ignore reversals', async () => {
  const {
    products: [p],
  } = await brand()
  const sid = id(),
    payment = id(),
    rid = id()
  await restock(rid, p!, 3, 135, [0, 0, 405])
  await sell(sid, p!, 1, 250, 100, 'Ana')
  await q('select record_payment($1,$2,150)', [payment, sid])
  await db.query("update sales set created_at='2025-12-31 15:59:00+00' where id=$1", [sid])
  await db.query(
    "update payments set created_at=case when at_sale then '2025-12-31 15:59:00+00'::timestamptz else '2025-12-31 16:00:00+00'::timestamptz end where sale_id=$1",
    [sid],
  )
  await db.query("update restocks set created_at='2025-12-20' where id=$1", [rid])
  const { monthly } = await import('../src/lib/reports')
  const report = async () =>
    monthly((await q('select json_agg(r) entries from v_activity r'))[0]!.entries, '2026-02')
  expect(await report()).toMatchObject([
    { period: '2025-12', tubo: 0, sales: 250, earned: 115, sold: 1, restocked: 3, purchases: 405 },
    { period: '2026-01', tubo: 115, sales: 0, sold: 0 },
    { period: '2026-02', tubo: 0, sales: 0, sold: 0 },
  ])
  expect(await as(db, id())('select * from v_activity')).toHaveLength(0)
  await voidEntry('payment', payment)
  expect((await report())[1]!.tubo).toBe(0)
  await voidEntry('sale', sid)
  expect((await report())[0]).toMatchObject({ sold: 0, earned: 0, sales: 0 })
})

test('chart numbers: daily tubo, running total, best sellers and weekdays', async () => {
  const { buildUp, byWeekday, inPeriod, topBy, tuboByDay } = await import('../src/lib/reports')
  const row = (created_at: string, collected_profit: number, voided_at: string | null = null) => ({ created_at, collected_profit, voided_at }) as any
  // 16:30 UTC is already the next day in Manila.
  const days = tuboByDay([row('2026-02-01T03:00:00Z', 100), row('2026-02-01T16:30:00Z', 65), row('2026-02-02T01:00:00Z', 10.1), row('2026-02-02T01:00:00Z', 999, 'undone')])
  expect([...days]).toEqual([['2026-02-01', 100], ['2026-02-02', 75.1]])
  const total = buildUp(days, '2026-02', '2026-02-03')
  expect(total).toHaveLength(28)
  expect(total.slice(0, 4)).toEqual([100, 175.1, 175.1, null])
  const sale = (created_at: string, product: string, brand: string, qty: number) => ({ created_at, product, brand, qty })
  const items = [sale('2026-01-31T16:30:00Z', 'Mango', 'A', 2), sale('2026-02-02T01:00:00Z', 'Mango', 'B', 1), sale('2026-01-31T10:00:00Z', 'Mint', 'A', 9)]
  const feb = inPeriod(items, '2026-02')
  expect(topBy(feb, 'product')).toEqual([{ name: 'Mango', note: 'A', value: 2 }, { name: 'Mango', note: 'B', value: 1 }])
  expect(byWeekday(feb)).toEqual([1, 0, 0, 0, 0, 0, 2]) // Feb 1, 2026 is a Sunday
})

test('chart shapes: waves stay inside the real values and axes reach the top', async () => {
  const { smoothPath, ticks } = await import('../src/lib/chart')
  const path = smoothPath([[0, 100], [10, 0], [20, 0], [30, 80], [40, 80]])
  const ys = [...path.matchAll(/,(-?[\d.]+)/g)].map((m) => Number(m[1]))
  expect(Math.min(...ys)).toBeGreaterThanOrEqual(0)
  expect(Math.max(...ys)).toBeLessThanOrEqual(100)
  for (const [max, whole] of [[0, true], [0, false], [1, true], [9, true], [4370, false], [98765, false]] as const) {
    const t = ticks(max, whole)
    expect(t.at(-1)!).toBeGreaterThanOrEqual(max)
    expect(t.length).toBeLessThanOrEqual(6)
    if (whole) expect(t.every(Number.isInteger)).toBe(true)
  }
})

test('an unfinished month is compared with the same days of the month before', async () => {
  const { before } = await import('../src/lib/reports')
  const row = (created_at: string, period: string, tubo: number) =>
    ({ created_at, period, voided_at: null, collected_profit: tubo, sales_total: 0, cost_sold: 0, units_sold: 0, units_in: 0, discounts: 0, purchase_cost: 0, amount: 0 }) as never
  const rows = [
    row('2026-01-31T16:30:00Z', '2026-02', 10), // Feb 1 in Manila
    row('2026-02-10T04:00:00Z', '2026-02', 100),
    row('2026-02-10T16:30:00Z', '2026-02', 1000), // Feb 11 in Manila
    row('2026-03-05T04:00:00Z', '2026-03', 5),
  ]
  expect(before(rows, '2026-03', '2026-03-10').tubo).toBe(110)
  expect(before(rows, '2026-03', '2026-04-02').tubo).toBe(1110)
  expect(before(rows, '2026-02', '2026-03-10').tubo).toBe(0)
})

test('security: outsiders get nothing, accounts never see each other, and tables cannot be written directly', async () => {
  const { products } = await brand()
  await restock(id(), products[0]!, 5, 135, [0, 0, 675])
  await q("select setup_shop('cash',$1,100,100,'')", [id()])
  await q("select setup_shop('debt',$1,250,135,'Sam')", [id()])
  await q('select checkout($1,$2,$3,$4,null)', [id(), JSON.stringify([{ product_id: products[0], qty: 1, price: 250, discount: 0 }]), 250, ''])
  await q('select reserve_stock($1,$2,1,$3)', [id(), products[0], 'Ana'])
  await q("select setup_shop('finish',$1,0,0,'')", [id()])
  const old = await brand('Old')
  await restock(id(), old.products[0]!, 1, 100, [0, 0, 100])
  await q('select archive_brand($1,1)', [old.b])

  const other = id()
  await db.query('insert into auth.users values ($1)', [other])
  const stranger = as(db, other), outsider = as(db, null)
  const relations = (await db.query<{ name: string; kind: string; rls: boolean; invoker: boolean }>(`
    select relname name, relkind kind, relrowsecurity rls, coalesce(reloptions::text like '%security_invoker=true%', false) invoker
    from pg_class where relnamespace='public'::regnamespace and relkind in ('r','v')`)).rows
  expect(relations.length).toBeGreaterThan(14)
  for (const r of relations) {
    // A new table or view has to be protected before this passes.
    expect(r.kind === 'v' ? r.invoker : r.rls, r.name).toBe(true)
    await expect(outsider(`select * from ${r.name}`), r.name).rejects.toThrow(/permission denied/)
    if (r.name === 'stock_shares') {
      await expect(q('select * from stock_shares')).rejects.toThrow(/permission denied/)
      await expect(stranger('select * from stock_shares')).rejects.toThrow(/permission denied/)
    } else if (r.name !== 'v_summary') {
      expect((await q(`select * from ${r.name}`)).length, r.name).toBeGreaterThan(0)
      expect(await stranger(`select * from ${r.name}`), r.name).toEqual([])
    }
    await expect(q(`delete from ${r.name}`), r.name).rejects.toThrow(/permission denied|cannot delete/)
  }
  expect((await stranger('select * from v_summary'))[0]).toMatchObject({ capital: '0', profit: '0', owed: '0', stock_qty: 0 })

  const open = await db.query(`select p.proname from pg_proc p where p.pronamespace='public'::regnamespace
    and has_function_privilege('anon', p.oid, 'execute')`)
  expect(open.rows).toEqual([{ proname: 'get_shared_stock' }])
  const loose = await db.query(`select p.proname from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef
    and not coalesce(p.proconfig::text like '%search_path=%', false)`)
  expect(loose.rows).toEqual([])
  // Undoing or editing someone else's entry by its id does nothing.
  const before = await q('select * from v_summary')
  for (const [kind, table] of [['sale', 'sales'], ['payment', 'payments'], ['restock', 'restocks'], ['fund', 'fund_moves'], ['removal', 'removals']]) {
    for (const row of await q(`select id from ${table}`)) await stranger('select void_entry($1,$2)', [kind, row.id]).catch(() => {})
    expect(await q(`select id from ${table} where voided_at is not null`), table).toEqual([])
  }
  await stranger('select save_product($1,$2,1)', [products[0], 'Hacked']).catch(() => {})
  await stranger('select archive_product($1,4)', [products[0]])
  await stranger('select archive_brand($1,4)', [(await q('select brand_id from v_products'))[0]!.brand_id])
  await expect(q('select remove_stock($1,4)', [[products[0]]])).rejects.toThrow(/permission denied/)
  await stranger('select release_stock($1)', [(await q('select id from holds'))[0]!.id])
  expect(await q('select id from holds where released')).toEqual([])
  expect((await q('select name from products'))[0]!.name).toBe('Mango')
  expect(await q('select * from v_summary')).toEqual(before)
  await expect(stranger('select reserve_stock($1,$2,1,$3)', [id(), products[0], 'x'])).rejects.toThrow(/Not enough/)
})

test('login rules: usernames, passwords and refusing a secret key in the build', async () => {
  const { cleanUsername, passwordProblem, usernameOf, usernameProblem } = await import('../src/lib/auth')
  const { keyProblem } = await import('../src/lib/key')
  expect(cleanUsername(' Boss_Deedz ')).toBe('boss_deedz')
  expect(usernameOf('boss@didipuffz.internal')).toBe('boss')
  for (const bad of ['ab', 'a b c', 'boss@x', 'x'.repeat(21), 'ñino']) expect(usernameProblem(bad), bad).not.toBe('')
  expect(usernameProblem('boss_15')).toBe('')
  expect(passwordProblem('short')).not.toBe('')
  expect(passwordProblem('boss12345', 'boss')).not.toBe('')
  expect(passwordProblem('₱'.repeat(25))).not.toBe('') // 75 bytes
  expect(passwordProblem('mango lychee 9', 'boss')).toBe('')
  const jwt = (role: string) => 'x.' + btoa(JSON.stringify({ role })) + '.y'
  const url = 'https://abc.supabase.co'
  expect(keyProblem(url, jwt('service_role'))?.secret).toBe(true)
  expect(keyProblem(url, 'sb_secret_abc')?.secret).toBe(true)
  expect(keyProblem(url, jwt('anon'))).toBeNull()
  expect(keyProblem(url, 'sb_publishable_abc')).toBeNull()
  expect(keyProblem(url + '/rest/v1', 'sb_publishable_abc')).not.toBeNull()
  const localApi = 'http://127.0.0.1:54321'
  expect(keyProblem(localApi, 'sb_publishable_abc', true)).toBeNull()
  expect(keyProblem(localApi, 'sb_publishable_abc')).not.toBeNull()
  expect(keyProblem(localApi, 'sb_secret_abc', true)?.secret).toBe(true)
})

test('pickup expense stays in FIFO cost and tubo can fund an entire new purchase', async () => {
  const { products: [product] } = await brand()
  const purchaseId = id()
  await q("select record_fund_move($1,'profit_in',2700,'Test')", [id()])
  await q("select record_fund_move($1,'capital_in',930,'Test')", [id()])
  const items = JSON.stringify([{ product_id: product, qty: 3, unit_cost: 135 }])
  const buy = () => q("select record_purchase($1,$2,0,505,0,100,'Gas')", [purchaseId, items])
  await buy()
  await buy()
  expect(await summary()).toMatchObject({ capital: 930, profit: 2195, stock_value: 505, stock_qty: 3 })
  expect((await q("select last_cost from v_products"))[0]!.last_cost).toBe('135.00')
  const [log] = await q("select purchase_cost, detail from v_activity where id=$1", [purchaseId])
  expect(Number(log!.purchase_cost)).toBe(505)
  expect(log!.detail).toContain('Gas')
  await sell(id(), product!, 3, 250, 750)
  expect(await summary()).toMatchObject({ capital: 1435, profit: 2440, stock_qty: 0 })
})

test('cash count compares against recorded buckets, saves one history entry and undoes both changes', async () => {
  const check = id()
  await q("select record_fund_move($1,'capital_in',930,'Test')", [id()])
  await q("select record_fund_move($1,'profit_in',2700,'Test')", [id()])
  await expect(q("select reconcile_cash($1,0,2700,4600,1200,'Count')", [id()])).rejects.toThrow('Cash changed')
  for (let retry = 0; retry < 2; retry++) {
    await q("select reconcile_cash($1,930,2700,4600,1200,'Count')", [check])
  }
  expect(await summary()).toMatchObject({ capital: 1200, profit: 3400, month_total: 0 })
  const log = await q("select * from v_activity where id=$1", [check])
  expect(log).toHaveLength(1)
  expect(Number(log[0]!.amount)).toBe(970)
  expect(Number(log[0]!.collected_profit)).toBe(0)
  await q("select void_entry('fund',$1)", [check])
  expect(await summary()).toMatchObject({ capital: 930, profit: 2700 })
})

test('personal use consumes available stock at cost without making a sale or utang', async () => {
  const { products: [product] } = await brand()
  await restock(id(), product!, 3, 135, [0, 0, 0], true)
  await q("select reserve_stock($1,$2,1,'Ana')", [id(), product])
  await expect(q("select record_personal_use($1,$2,3,405)", [id(), product])).rejects.toThrow('Available stock')
  await expect(q("select record_personal_use($1,$2,1,100)", [id(), product])).rejects.toThrow('Stock cost')
  const removal = id()
  await q("select record_personal_use($1,$2,2,270)", [removal, product])
  expect(await summary()).toMatchObject({ stock_qty: 1, stock_value: 135, capital: 0, profit: 0, owed: 0, month_qty: 0 })
  const [log] = await q("select * from v_activity where id=$1", [removal])
  expect(log!.title).toBe('Personal use, 2 items')
  await q("select void_entry('removal',$1)", [removal])
  expect(await summary()).toMatchObject({ stock_qty: 3, stock_value: 405 })
})

test('guest stock links expose only unreserved stock for the publishing shop and can be revoked', async () => {
  const { products: [lime, mango] } = await brand('Test Brand', 250, ['Lime', 'Mango'])
  await restock(id(), mango!, 3, 135, [0, 0, 0], true)
  await restock(id(), lime!, 1, 100, [0, 0, 0], true)
  await q("select reserve_stock($1,$2,1,'Private buyer')", [id(), lime])
  const guest = as(db, null)
  const other = id()
  await db.query('insert into auth.users values ($1)', [other])
  const stranger = as(db, other)

  const get = async (code: string) => (await guest('select get_shared_stock($1) catalog', [code]))[0]!.catalog
  expect(await get(id())).toBeNull()
  await expect(guest("select publish_stock_share('Guests cannot publish')")).rejects.toThrow(/permission denied/)

  const share = (await q("select publish_stock_share('My shop') share"))[0]!.share
  const catalog = { title: 'My shop', brands: [{ name: 'Test Brand', items: [{ name: 'Mango', available: 3 }] }] }
  expect(await get(share.code)).toEqual(catalog)
  expect((await stranger('select get_stock_share() share'))[0]!.share).toBeNull()
  await stranger('select unpublish_stock_share()')
  expect(await get(share.code)).toEqual(catalog)

  await sell(id(), mango!, 2, 250, 500)
  expect(await get(share.code)).toEqual({
    title: 'My shop', brands: [{ name: 'Test Brand', items: [{ name: 'Mango', available: 1 }] }],
  })
  await q('select archive_product($1,1)', [mango])
  expect(await get(share.code)).toEqual({ title: 'My shop', brands: [] })
  await q('select unpublish_stock_share()')
  expect(await get(share.code)).toBeNull()
  expect((await q("select publish_stock_share('My shop') share"))[0]!.share.code).not.toBe(share.code)
})
