import assert from 'node:assert/strict'
import { randomUUID as id } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { monthly } from '../src/lib/reports.ts'
import type { Activity, Summary } from '../src/lib/api.ts'

const api = 'http://127.0.0.1:54321'
const publicKey = process.env.DIDIPUFFZ_LOCAL_PUBLISHABLE_KEY
const serviceKey = process.env.DIDIPUFFZ_LOCAL_TEST_SERVICE_KEY
assert(publicKey && serviceKey, 'Run npm run test:kiri from a running local Kiri stack.')

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } }
const admin = createClient(api, serviceKey, clientOptions)
const publicClient = () => createClient(api, publicKey, clientOptions)

async function account(t: TestContext) {
  const email = 'kiri_' + id().slice(0, 12) + '@didipuffz.internal'
  const password = id()
  const client = publicClient()
  const result = await client.auth.signUp({ email, password })
  assert.ifError(result.error)
  assert(result.data.session, 'Local signup should create a session')
  const userId = result.data.session.user.id
  t.after(async () => assert.ifError((await admin.auth.admin.deleteUser(userId)).error))
  return { client, email, password }
}

async function rpc(client: SupabaseClient, name: string, args: Record<string, unknown>) {
  const { error } = await client.rpc(name, args)
  if (error) throw new Error(name + ' returned ' + error.message)
}
async function invalid(client: SupabaseClient, name: string, args: Record<string, unknown>, message: RegExp) {
  const { error } = await client.rpc(name, args)
  assert(error, name + ' accepted invalid input')
  assert.match(error.message, message)
}

async function rows<T>(client: SupabaseClient, view: string, columns = '*'): Promise<T[]> {
  const { data, error } = await client.from(view).select(columns)
  assert.ifError(error)
  return data as T[]
}
async function summary(client: SupabaseClient, expected: Partial<Summary>) {
  const [actual] = await rows<Summary>(client, 'v_summary')
  assert(actual)
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(actual[key as keyof Summary], value, 'Summary ' + key)
  }
}
async function log(client: SupabaseClient) {
  return rows<Activity>(client, 'v_activity')
}
async function brand(client: SupabaseClient, flavors: string[], price = 250.05) {
  const brandId = id()
  await rpc(client, 'save_brand', {
    p_id: brandId,
    p_name: 'Audit stock',
    p_price: price,
    p_flavors: flavors,
  })
  const products = await rows<{ id: string; name: string }>(client, 'v_products', 'id,name')
  return { brandId, products: new Map(products.map((product) => [product.name, product.id])) }
}
async function setup(
  client: SupabaseClient,
  action: string,
  amount = 0,
  capital = 0,
  buyer = '',
  entry = id(),
) {
  await rpc(client, 'setup_shop', {
    p_action: action,
    p_id: entry,
    p_amount: amount,
    p_capital: capital,
    p_buyer: buyer,
  })
}
const batch = (product: string, qty: number, cost: number) => ({ product_id: product, qty, unit_cost: cost })
const line = (product: string, qty: number, price: number, discount = 0) => ({
  product_id: product,
  qty,
  price,
  discount,
})

test('opening state, catalog edits, purchase allocation, held stock, sale, payments, removals and cash count', async (t) => {
  const { client } = await account(t)
  const { brandId, products } = await brand(client, ['Mango', 'Lime'])
  const mango = products.get('Mango')!,
    lime = products.get('Lime')!
  const openingDebt = id(),
    cashId = id()
  const undo = (kind: string, entry: string) => rpc(client, 'void_entry', { p_kind: kind, p_id: entry })
  const checkAvailable = async (product: string, amount: number) => {
    const all = await rows<{ id: string; on_hand: number }>(client, 'v_products')
    assert.equal(all.find((item) => item.id === product)?.on_hand, amount)
  }

  await t.test('setup, starting cash and debt, duplicate names, and editable catalog', async () => {
    await setup(client, 'cash', 500.04, 1000.03, '', cashId)
    await setup(client, 'cash', 500.04, 1000.03, '', cashId)
    await setup(client, 'debt', 50.05, 30.03, 'Ana', openingDebt)
    await rpc(client, 'record_restock', {
      p_id: id(),
      p_items: [batch(mango, 1, 100.01), batch(lime, 1, 80.02)],
      p_opening: true,
    })
    await setup(client, 'finish')
    await invalid(
      client,
      'setup_shop',
      { p_action: 'debt', p_id: id(), p_amount: 100, p_capital: 50, p_buyer: 'Ana' },
      /finished/i,
    )
    await invalid(
      client,
      'save_brand',
      { p_id: id(), p_name: 'audit stock', p_price: 200, p_flavors: [] },
      /already/i,
    )
    await rpc(client, 'save_brand', {
      p_id: brandId,
      p_name: 'Audit stock renamed',
      p_price: 250.05,
      p_flavors: ['LIME', 'New'],
    })
    assert.equal((await rows(client, 'v_products')).length, 3)
    await rpc(client, 'save_product', { p_id: lime, p_name: 'Lime', p_price: 180.04 })
    await summary(client, {
      capital: 1000.03,
      profit: 500.04,
      owed: 50.05,
      stock_qty: 2,
      stock_value: 180.03,
      month_total: 0,
    })
  })

  const purchase = id()
  await t.test('multi-source purchase and exact centavo allocation', async () => {
    const args = {
      p_id: purchase,
      p_items: [batch(mango, 3, 135.12)],
      p_from_capital: 200.01,
      p_from_profit: 250.02,
      p_new_money: 55.34,
      p_pickup_cost: 100.01,
      p_pickup_note: 'Test pickup',
    }
    await invalid(client, 'record_purchase', { ...args, p_new_money: 55.33 }, /does not match/)
    await rpc(client, 'record_purchase', args)
    await rpc(client, 'record_purchase', args)
    await summary(client, { capital: 800.02, profit: 250.02, stock_qty: 5, stock_value: 685.4 })
    const movement = (await log(client)).find((row) => row.id === purchase)
    assert.equal(movement?.purchase_cost, 505.37)
    assert.equal(movement?.amount, -450.03)
    assert.equal(movement?.units_in, 3)
  })

  const reservation = id(),
    order = id()
  await t.test('reserve, release, and sell a discounted basket with partial payment', async () => {
    const temporaryHold = id()
    await rpc(client, 'reserve_stock', {
      p_id: temporaryHold,
      p_product: mango,
      p_qty: 1,
      p_buyer: 'Temporary',
    })
    await checkAvailable(mango, 3)
    await rpc(client, 'release_stock', { p_id: temporaryHold })
    await checkAvailable(mango, 4)
    await rpc(client, 'reserve_stock', { p_id: reservation, p_product: mango, p_qty: 2, p_buyer: 'Ana' })
    await checkAvailable(mango, 2)
    await summary(client, { stock_qty: 5, stock_value: 685.4 })
    const args = {
      p_id: order,
      p_items: [line(mango, 2, 250.05, 25.03), line(lime, 1, 180.04, 10.05)],
      p_paid: 200.03,
      p_buyer: 'Ana',
      p_hold: reservation,
    }
    await invalid(client, 'checkout', { ...args, p_paid: 645.07 }, /payment/i)
    await checkAvailable(mango, 2)
    await rpc(client, 'checkout', args)
    await rpc(client, 'checkout', args)
    await summary(client, {
      capital: 1000.05,
      profit: 250.02,
      owed: 495.08,
      stock_qty: 2,
      stock_value: 336.91,
      month_total: 645.06,
      month_profit: 296.57,
      month_discount: 35.08,
      month_qty: 3,
    })
    await invalid(client, 'void_entry', { p_kind: 'restock', p_id: purchase }, /already sold/)
  })

  await t.test(
    'collect oldest balances first, attribute tubo to cash received, then undo all allocations',
    async () => {
      const payment = id(),
        finalPayment = id()
      const args = { p_id: payment, p_sales: [order, openingDebt], p_amount: 250.1 }
      await invalid(client, 'collect_payment', { ...args, p_amount: 495.09 }, /Balance changed/)
      await rpc(client, 'collect_payment', args)
      await rpc(client, 'collect_payment', args)
      await summary(client, { capital: 1178.54, profit: 321.63, owed: 244.98 })
      await rpc(client, 'record_payment', { p_id: finalPayment, p_sale_id: order, p_amount: 244.98 })
      await summary(client, { capital: 1178.54, profit: 566.61, owed: 0 })
      const report = monthly(await log(client)).at(-1)
      assert.equal(report?.tubo, 316.59)
      assert.equal(report?.earned, 296.57)
      assert.equal(report?.sold, 3)
      assert.equal(report?.cash, 1745.15)
      await undo('payment', finalPayment)
      await undo('payment', payment)
      await summary(client, { capital: 1000.05, profit: 250.02, owed: 495.08 })
      assert.equal(monthly(await log(client)).at(-1)?.tubo, 0)
    },
  )

  await t.test('personal use, stock removal, undo, and case-insensitive brand history', async () => {
    const personal = id()
    const use = { p_id: personal, p_product: mango, p_qty: 1, p_expected_cost: 168.46 }
    await invalid(client, 'record_personal_use', { ...use, p_expected_cost: 168.45 }, /cost changed/i)
    await rpc(client, 'record_personal_use', use)
    await rpc(client, 'record_personal_use', use)
    await summary(client, {
      capital: 1000.05,
      profit: 250.02,
      owed: 495.08,
      stock_qty: 1,
      stock_value: 168.45,
    })
    assert.match((await log(client)).find((row) => row.id === personal)!.title, /Personal use/)
    await undo('removal', personal)
    await invalid(client, 'archive_product', { p_id: mango, p_stock: 1 }, /still stock/i)
    await rpc(client, 'archive_product', { p_id: mango, p_stock: 2 })
    const removal = (await log(client)).find((row) => row.title.startsWith('Removed stock'))
    assert(removal)
    await summary(client, { stock_qty: 0, stock_value: 0, owed: 495.08 })
    await undo('removal', removal.id)
    await rpc(client, 'archive_brand', { p_id: brandId, p_stock: 2 })
    assert.equal((await rows(client, 'v_products')).length, 0)
    const archive = (await log(client)).find((row) => row.title.startsWith('Removed stock') && !row.voided_at)
    assert(archive)
    await undo('removal', archive.id)
    await summary(client, { stock_qty: 2, stock_value: 336.91 })
  })

  await t.test(
    'cash withdrawal, stale cash count, balanced adjustments, and sale and restock undo',
    async () => {
      const move = { p_id: id(), p_kind: 'profit_out', p_amount: 20.01, p_note: 'Test withdrawal' }
      await invalid(client, 'record_fund_move', { ...move, p_amount: 250.03 }, /Tubo is only/)
      await rpc(client, 'record_fund_move', move)
      await summary(client, { profit: 230.01 })
      await undo('fund', move.p_id)
      const cash = {
        p_id: id(),
        p_expected_capital: 1000.05,
        p_expected_profit: 250.02,
        p_counted: 1251.11,
        p_capital: 900.04,
        p_note: 'Test count',
      }
      await invalid(client, 'reconcile_cash', { ...cash, p_expected_profit: 250.01 }, /Cash changed/)
      await rpc(client, 'reconcile_cash', cash)
      await rpc(client, 'reconcile_cash', cash)
      await summary(client, { capital: 900.04, profit: 351.07 })
      const cashEntries = (await log(client)).filter((row) => row.id === cash.p_id)
      assert.equal(cashEntries.length, 1)
      assert.equal(cashEntries[0]!.amount, 1.04)
      assert.equal(cashEntries[0]!.collected_profit, 0)
      await undo('fund', cash.p_id)
      await undo('sale', order)
      await undo('restock', purchase)
      await summary(client, {
        capital: 1000.03,
        profit: 500.04,
        owed: 50.05,
        stock_qty: 2,
        stock_value: 180.03,
        month_qty: 0,
        month_total: 0,
        month_profit: 0,
        month_discount: 0,
      })
    },
  )
})

test('login, password update, row isolation and simultaneous checkout', async (t) => {
  const { client, email, password } = await account(t)
  const { client: other } = await account(t)
  const { brandId, products } = await brand(client, ['Mango'])
  const mango = products.get('Mango')!
  await rpc(client, 'record_restock', { p_id: id(), p_opening: true, p_items: [batch(mango, 1, 100.01)] })
  const secondDevice = publicClient()
  assert.ifError((await secondDevice.auth.signInWithPassword({ email, password })).error)
  assert.equal((await rows(secondDevice, 'v_products')).length, 1)
  assert.equal((await rows(other, 'v_products')).length, 0)
  assert.equal((await log(other)).length, 0)
  assert((await publicClient().from('v_activity').select('*')).error)
  assert((await other.from('brands').update({ name: 'Should fail' }).eq('id', brandId)).error)
  await rpc(other, 'archive_brand', { p_id: brandId, p_stock: 1 })
  assert.equal((await rows(client, 'v_products')).length, 1)

  const checkout = (device: SupabaseClient) =>
    device.rpc('checkout', {
      p_id: id(),
      p_items: [line(mango, 1, 90)],
      p_paid: 90,
      p_buyer: '',
    })
  const results = await Promise.all([checkout(client), checkout(secondDevice)])
  const failures = results.filter((result) => result.error)
  assert.equal(failures.length, 1)
  assert.match(failures[0]!.error!.message, /Only 0 left in stock/)
  await summary(client, { capital: 90, profit: 0, owed: 0, stock_qty: 0, month_qty: 1, month_profit: -10.01 })

  const nextPassword = id()
  assert((await client.auth.updateUser({ password: nextPassword, current_password: id() })).error)
  assert.ifError((await client.auth.updateUser({ password: nextPassword, current_password: password })).error)
  assert.ifError((await client.auth.signOut({ scope: 'others' })).error)
  assert((await publicClient().auth.signInWithPassword({ email, password })).error)
  assert.ifError((await publicClient().auth.signInWithPassword({ email, password: nextPassword })).error)
})

test('money inputs reject sub-cent precision before rounding can change the ledger', async (t) => {
  const { client } = await account(t)
  const { products } = await brand(client, ['Mango'])
  const mango = products.get('Mango')!
  await setup(client, 'cash', 100, 100)
  await invalid(
    client,
    'record_purchase',
    {
      p_id: id(),
      p_items: [batch(mango, 1, 100)],
      p_pickup_cost: 0,
      p_pickup_note: '',
      p_from_capital: 50.005,
      p_from_profit: 49.995,
      p_new_money: 0,
    },
    /centavo|decimal/i,
  )
  await summary(client, { capital: 100, profit: 100, stock_qty: 0, stock_value: 0 })
  await invalid(
    client,
    'record_fund_move',
    { p_id: id(), p_kind: 'capital_in', p_amount: 1.005 },
    /centavo|decimal/i,
  )
  await invalid(
    client,
    'setup_shop',
    {
      p_action: 'debt',
      p_id: id(),
      p_amount: 20.005,
      p_capital: 10,
      p_buyer: 'Precision test',
    },
    /decimal/i,
  )
  await invalid(
    client,
    'record_restock',
    {
      p_id: id(),
      p_items: [batch(mango, 1, 100.005)],
      p_opening: true,
    },
    /decimal/i,
  )
  await rpc(client, 'record_restock', { p_id: id(), p_items: [batch(mango, 1, 100)], p_opening: true })
  const sale = {
    p_id: id(),
    p_product_id: mango,
    p_qty: 1,
    p_unit_price: 150,
    p_paid: 100.005,
    p_buyer: 'Precision test',
  }
  await invalid(client, 'record_sale', sale, /decimal/i)
  await rpc(client, 'record_sale', { ...sale, p_paid: 100 })
  await invalid(client, 'record_payment', { p_id: id(), p_sale_id: sale.p_id, p_amount: 1.005 }, /decimal/i)
  await summary(client, { capital: 200, profit: 100, stock_qty: 0, owed: 50, month_total: 150 })
})

test('anonymous stock links expose a live, read-only catalog and stop working when revoked', async (t) => {
  const { client } = await account(t)
  const { client: other } = await account(t)
  const { products } = await brand(client, ['Mango', 'Sold out example'])
  const { products: otherProducts } = await brand(other, ['Private flavor'])
  const mango = products.get('Mango')!
  await rpc(client, 'record_restock', { p_id: id(), p_items: [batch(mango, 2, 135)], p_opening: true })
  await rpc(other, 'record_restock', {
    p_id: id(), p_items: [batch(otherProducts.get('Private flavor')!, 4, 110)], p_opening: true,
  })

  const guests = publicClient()
  assert((await guests.from('stock_shares').select()).error)
  assert((await guests.from('v_products').select()).error)
  assert((await guests.rpc('publish_stock_share', { p_title: 'Test' })).error)
  const { data: shared, error } = await client.rpc('publish_stock_share', { p_title: 'Audit catalog' })
  assert.ifError(error)

  async function guestCatalog() {
    // Match the browser's actual unauthenticated HTTP request.
    const response = await fetch(api + '/rest/v1/rpc/get_shared_stock', {
      method: 'POST',
      headers: { apikey: publicKey!, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_code: shared.code }),
    })
    assert.equal(response.status, 200)
    return response.json()
  }

  const expected = (available: number) => ({
    title: 'Audit catalog',
    brands: [{ name: 'Audit stock', items: [{ name: 'Mango', available }] }],
  })
  assert.deepEqual(await guestCatalog(), expected(2))
  await rpc(other, 'unpublish_stock_share', {})
  const hold = id()
  await rpc(client, 'reserve_stock', { p_id: hold, p_product: mango, p_qty: 1, p_buyer: 'Private name' })
  assert.deepEqual(await guestCatalog(), expected(1))
  await rpc(client, 'release_stock', { p_id: hold })
  assert.deepEqual(await guestCatalog(), expected(2))
  await rpc(client, 'unpublish_stock_share', {})
  assert.equal(await guestCatalog(), null)
})
