// Development only. One temporary shop shared by tabs on this machine.
import { randomUUID } from 'node:crypto'
import { createServer } from 'vite'
import { as, createDb } from './tests/db.ts'

const db = await createDb()
const user = randomUUID()
await db.query('insert into auth.users values ($1)', [user])
const query = as(db, user)

if (process.argv.includes('--sample')) {
  await fillSampleShop()
  await db.exec('analyze') // a real server does this by itself; without it the first reports load slowly
}

/** About six months of made-up sales. Uses the same functions as the app, then moves the dates back. */
async function fillSampleShop() {
  let seed = 7
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const pick = (list) => list[Math.floor(random() * list.length)]
  const DAY = 86_400_000
  const today = Date.now()

  await query("select setup_shop('cash',$1,0,2000,'')", [randomUUID()])
  await query("select setup_shop('debt',$1,250,135,'Sam')", [randomUUID()])
  await query("select setup_shop('finish',$1,0,0,'')", [randomUUID()])
  const costs = { Fruitbar: 135, Cloudline: 150, 'Frost Pods': 160 }
  await query("select save_brand($1,'Fruitbar',250,array['Mango','Grapes','Lychee','Watermelon','Strawberry'])", [randomUUID()])
  await query("select save_brand($1,'Cloudline',280,array['Banana Ice','Mixed Berries','Peach','Black Currant'])", [randomUUID()])
  await query("select save_brand($1,'Frost Pods',300,array['Mint','Blueberry','Pineapple'])", [randomUUID()])
  const products = await query('select p.id,p.name,p.price::float price,b.name brand from v_products p join brands b on b.id=p.brand_id order by b.created_at,p.name')
  // Some flavors sell more than others.
  const popular = products.flatMap((p, i) => Array(['Mango', 'Lychee', 'Mint', 'Mixed Berries'].includes(p.name) ? 5 : 1 + (i % 3)).fill(p))
  const stock = new Map(products.map((p) => [p.id, 0]))
  const move = (table, id, at) => db.query(`update ${table} set created_at=$1 where id=$2`, [new Date(at).toISOString(), id])

  async function restock(at, lines) {
    if (!lines.length) return
    const id = randomUUID()
    const items = lines.map(([p, qty]) => ({ product_id: p.id, qty, unit_cost: costs[p.brand] }))
    const total = items.reduce((n, i) => n + i.qty * i.unit_cost, 0)
    const [{ capital }] = await query('select capital::float from v_summary')
    const own = Math.min(total, Math.max(0, capital))
    await query('select record_restock($1,$2,$3,0,$4,false)', [id, JSON.stringify(items), own, total - own])
    await move('restocks', id, at)
    for (const [p, qty] of lines) stock.set(p.id, stock.get(p.id) + qty)
  }

  for (let ago = 172; ago >= 0; ago--) {
    const at = today - ago * DAY
    const weekday = new Date(at + 8 * 3_600_000).getUTCDay()
    if (ago % 12 === 4) {
      await restock(at - 3_600_000, products.filter((p) => stock.get(p.id) < 4).map((p) => [p, popular.filter((x) => x === p).length > 3 ? 9 : 3]))
    }
    // Busier on Friday and Saturday, and slowly growing.
    const chance = (weekday >= 5 ? 2.6 : 1.1) * (0.7 + (172 - ago) / 260)
    const sales = Math.floor(chance * (0.35 + random() * 1.1))
    for (let i = 0; i < sales; i++) {
      const p = pick(popular)
      if (!stock.get(p.id)) continue
      const id = randomUUID()
      const discount = random() < 0.2 ? 50 : 0
      const unpaid = ago < 40 && random() < 0.1
      const when = Math.min(at - i * 1_800_000, today - 60_000)
      await query('select checkout($1,$2,$3,$4,null)', [
        id, JSON.stringify([{ product_id: p.id, qty: 1, price: p.price, discount }]),
        unpaid ? 100 : p.price - discount, unpaid ? pick(['Ana', 'Jem', 'Rico']) : '',
      ])
      stock.set(p.id, stock.get(p.id) - 1)
      await move('sales', id, when)
      await db.query('update payments set created_at=$1 where sale_id=$2', [new Date(when).toISOString(), id])
    }
    if (ago % 30 === 2) {
      const id = randomUUID()
      const [{ profit }] = await query('select profit::float from v_summary')
      const amount = Math.floor(profit * 0.8)
      if (amount > 0) {
        await query("select record_fund_move($1,'profit_out',$2,'Personal')", [id, amount])
        await move('fund_moves', id, at)
      }
    }
  }
}

// JSON conversion in Postgres keeps numeric amounts consistent with PostgREST.
const snapshot = `select json_build_object(
  'brands', array(select b from brands b where archived_at is null order by created_at,id),
  'products', array(select p from v_products p order by name,id),
  'batches', array(select b from v_batches b where remaining>0 order by seq),
  'unpaid', array(select s from v_sales s where voided_at is null and balance>0 order by created_at,id),
  'buyers', array(select name from customers order by name),
  'holds', array(select h from holds h where not released order by id),
  'summary', (select s from v_summary s),
  'setup', not exists(select from shop_setup where finished)
) as result`

// Only expose the app's writes. Function signatures come from the local migrations.
const writes = new Map()
for (const name of [
  'save_brand',
  'save_product',
  'archive_product',
  'archive_brand',
  'checkout',
  'reserve_stock',
  'release_stock',
  'collect_payment',
  'setup_shop',
  'record_restock',
  'record_purchase',
  'record_personal_use',
  'reconcile_cash',
  'record_fund_move',
  'void_entry',
]) {
  const [signature] = await query(
    `select string_agg(format('%I %s',arg,format_type(t,null)),', ' order by pos) fields,
    string_agg(format('x.%I',arg),', ' order by pos) params
    from pg_proc p, unnest(p.proargnames,p.proargtypes::oid[]) with ordinality a(arg,t,pos)
    where p.pronamespace='public'::regnamespace and p.proname=$1`,
    [name],
  )
  writes.set(
    name,
    `select public.${name}(${signature.params}) from json_to_record($1::json) x(${signature.fields})`,
  )
}

async function run({ action, args }) {
  if (action === 'snapshot') return (await query(snapshot))[0].result
  if (action === 'get_stock_share') return (await query('select public.get_stock_share() result'))[0].result
  if (action === 'publish_stock_share') {
    return (await query('select public.publish_stock_share($1) result', [args.p_title]))[0].result
  }
  if (action === 'unpublish_stock_share') {
    await query('select public.unpublish_stock_share()')
    return null
  }
  if (action === 'get_shared_stock') {
    return (await as(db, null)('select public.get_shared_stock($1) result', [args.p_code]))[0].result
  }
  if (action === 'activity') {
    return (
      await query(
        'select array_to_json(array(select a from v_activity a order by created_at desc,id limit $1)) result',
        [args.limit],
      )
    )[0].result
  }
  if (action === 'items') {
    return (
      await query(`select coalesce(json_agg(i),'[]') result from (
        select s.created_at,s.qty,p.name product,b.name brand from sales s
        join products p on p.id=s.product_id join brands b on b.id=p.brand_id
        where s.voided_at is null and s.opening_cost is null order by s.created_at) i`)
    )[0].result
  }
  if (!writes.has(action)) throw new Error('Unknown demo action.')
  await query(writes.get(action), [JSON.stringify(args)])
  return null
}

const server = await createServer({
  mode: 'demo',
  server: { host: '127.0.0.1', port: Number(process.env.PORT) || 5175, strictPort: true, cors: false },
  plugins: [
    {
      name: 'temporary-shop',
      configureServer(vite) {
        vite.middlewares.use('/__demo', async (req, res) => {
          const host = '127.0.0.1:' + req.socket.localPort
          if (
            req.method !== 'POST' ||
            req.headers.host !== host ||
            req.headers.origin !== 'http://' + host ||
            req.headers['content-type'] !== 'application/json'
          ) {
            return res.writeHead(403).end()
          }
          res.setHeader('Content-Type', 'application/json')
          try {
            let body = ''
            req.setEncoding('utf8')
            for await (const part of req) body += part
            res.end(JSON.stringify(await run(JSON.parse(body))))
          } catch (error) {
            res.writeHead(400).end(JSON.stringify({ message: error.message }))
          }
        })
      },
    },
  ],
})
await server.listen()
server.printUrls()
