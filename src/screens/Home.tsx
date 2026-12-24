import { useMemo, useState } from 'react'
import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeftRight, ArrowRight, PackagePlus, Plus, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ToggleGroup } from '@/components/ui/toggle-group'
import type { Open, Records } from '../App'
import { Legend, Plot, RankBars, type Series } from '../charts'
import type { Snapshot } from '../lib/api'
import { peso, round } from '../lib/money'
import { byWeekday, currentPeriod, dayName, inPeriod, lastDays, topBy, tuboByDay, weekdays } from '../lib/reports'
import { Count } from '../motion'
import { Empty, SplitBar, Tag } from '../ui'

const ranges: Record<string, string> = { 7: '7 days', 30: '30 days', 90: '90 days' }
const more = 'inline-flex min-h-8 items-center justify-self-start font-[650] text-primary hover:underline'
const item = 'flex min-h-15 items-center gap-3'


export function Home({ data, records, open }: { data: Snapshot; records: Records; open: (o: Open) => void }) {
  const s = data.summary
  const [picking, setPicking] = useState(0) // counts up on each opening; negative is closed
  const stopPicking = () => setPicking((n) => -n)
  const [query, setQuery] = useState('')
  const [attention, setAttention] = useState(false)
  const [range, setRange] = useState(30)

  const tubo = useMemo(() => {
    const byDay = tuboByDay(records.rows ?? [])
    const all = lastDays(range * 2).map((day) => ({ day, value: byDay.get(day) ?? 0 }))
    // Three months of single days is noise, so 90 days is grouped into 15 blocks of 6 days.
    const size = range === 90 ? 6 : 1
    const group = (list: typeof all) =>
      Array.from({ length: list.length / size }, (_, i) => {
        const part = list.slice(i * size, (i + 1) * size)
        return { from: part[0]!.day, to: part.at(-1)!.day, value: round(part.reduce((n, d) => n + d.value, 0)) }
      })
    const before = group(all.slice(0, range)), now = group(all.slice(range))
    const sum = (list: typeof now) => round(list.reduce((n, d) => n + d.value, 0))
    return { before, now, total: sum(now), earlier: sum(before) }
  }, [records.rows, range])
  const waves: Series[] = [
    { name: `previous ${range} days`, hue: 'ghost', values: tubo.before.map((d) => d.value) },
    { name: `last ${range} days`, hue: 'grape', values: tubo.now.map((d) => d.value) },
  ]
  const change = round(tubo.total - tubo.earlier)
  const month = useMemo(() => inPeriod(records.items ?? [], currentPeriod()), [records.items])

  const brandOf = (id: string) => data.brands.find((b) => b.id === id)?.name ?? ''
  const products = data.products.map((p) => ({ ...p, brand: brandOf(p.brand_id) }))
  const people = [...Map.groupBy(data.unpaid, (u) => u.buyer)]
    .map(([name, sales]) => ({ name, sales, total: round(sales.reduce((n, r) => n + r.balance, 0)) }))
    .sort((a, b) => b.total - a.total)
  const choices = products.filter(
    (p) => p.on_hand > 0 && `${p.brand} ${p.name}`.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const needs = products.filter((p) => p.on_hand <= 2).sort((a, b) => a.on_hand - b.on_hand)
  const stock = (attention ? needs : products.toSorted((a, b) => b.sold - a.sold)).slice(0, 8)
  const brandStock = data.brands
    .map((b) => ({ name: b.name, value: products.filter((p) => p.brand_id === b.id).reduce((n, p) => n + p.on_hand, 0) }))
    .sort((a, b) => b.value - a.value)

  if (data.setup) {
    return (
      <section className="-mx-gutter -mt-5 grid justify-items-start gap-4 bg-mango px-gutter py-10 md:-mt-7">
        <h1>Set up your inventory</h1>
        <p>Enter what you already have. Each step saves on its own, and you can skip any that don't apply.</p>
        <ol className="grid w-full gap-3 md:grid-cols-3">
          {[
            { name: 'Starting cash', note: `${peso(s.capital + s.profit)} recorded`, disabled: !!(s.capital || s.profit), go: () => open({ sheet: 'setup', step: 'cash' }) },
            { name: 'Stock you already have', note: `${s.stock_qty} item${s.stock_qty === 1 ? '' : 's'} recorded`, go: () => open({ sheet: 'restock', opening: true }) },
            { name: 'Utang people owe you', note: `${peso(s.owed)} recorded`, go: () => open({ sheet: 'setup', step: 'debt' }) },
          ].map((step, i) => (
            <motion.li key={step.name} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', duration: 0.6, bounce: 0.2, delay: 0.1 + i * 0.08 }}>
              <Button variant="outline" disabled={step.disabled} onClick={step.go} className="min-h-26 w-full flex-col items-start gap-0 border-0 text-[1.1rem]">
                <span className="text-primary">{i + 1}</span>
                {step.name}
                <small>{step.note}</small>
              </Button>
            </motion.li>
          ))}
        </ol>
        <Button size="lg" onClick={() => open({ sheet: 'setup', step: 'finish' })}>Finish setup</Button>
      </section>
    )
  }

  return (
    <>
      <section className="-mx-gutter -mt-5 grid grid-cols-[minmax(0,1fr)] bg-mango px-gutter pt-5 [--chart-1:var(--berry)] [--chart-5:#e27a0c] md:-mt-7 md:pt-7">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <h1 className="flex-1 md:flex-none">Tubo</h1>
          <ToggleGroup label="Chart range" options={ranges} value={String(range)} onChange={(r) => setRange(Number(r))}
            className="bg-berry/12" pill="bg-berry" chosen="text-white" />
          <div className="flex flex-[1_1_100%] gap-2.5 md:ml-auto md:flex-none">
            <Button size="lg" variant="outline" className="flex-1 border-0 md:flex-none" onClick={() => open({ sheet: 'restock' })}><PackagePlus />Restock</Button>
            <Button size="lg" className="flex-1 md:flex-none" onClick={() => { setQuery(''); setPicking((n) => Math.abs(n) + 1) }}><Plus />New sale</Button>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-end gap-x-5 gap-y-2 md:mt-7">
          <strong data-slot="figure" className="font-display text-[clamp(2.6rem,6.2vw,5.6rem)] leading-none font-bold tracking-[-0.05em]">
            {records.rows ? <Count value={tubo.total} format={peso} /> : '₱'}
          </strong>
          {!records.rows && !records.error && <p>Loading…</p>}
          {records.rows && (
            <p className="text-[1.05rem] leading-snug">
              collected in the last {range} days
              <b className="block">
                {!tubo.total && !tubo.earlier ? 'Record a sale to start the wave.' : <>{change === 0 ? 'Same as' : `${peso(Math.abs(change))} ${change > 0 ? 'more than' : 'less than'}`} the {range} days before</>}
              </b>
            </p>
          )}
        </div>
        {records.error && <p role="alert">Charts could not load. {records.error}</p>}
        <div className="mt-4"><Legend line series={waves} /></div>
        <Plot className="-mx-gutter mt-1" shape="wave" bleed height={270} label={`Tubo collected over the last ${range} days`}
          x={tubo.now.map((d) => dayName(d.to))}
          titles={tubo.now.map((d) => (d.from === d.to ? dayName(d.to, true) : `${dayName(d.from)} to ${dayName(d.to)}`))}
          series={waves} format={peso} />
      </section>

      <section className="-mx-gutter -mt-5 grid gap-6 bg-card px-gutter py-6 md:-mt-6 lg:grid-cols-[minmax(300px,1fr)_minmax(0,2fr)] lg:items-center lg:gap-12">
        <div className="grid gap-3">
          <h2 className="flex items-baseline justify-between gap-4">
            Cash on hand <strong className="text-[1.6rem] tracking-[-0.03em]"><Count value={round(s.capital + s.profit)} format={peso} /></strong>
          </h2>
          <SplitBar capital={s.capital} profit={s.profit} cash />
          <small>Money available now. Unsold stock still holds some of your puhunan.</small>
          {(s.capital < 0 || s.profit < 0) && <p className="border-l-3 border-chart-3 pl-3">Below zero because something was undone after its money was spent.</p>}
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" variant="outline" onClick={() => open({ sheet: 'cash_count' })}>Check cash balance</Button>
            <Button variant="link" size="inline" onClick={() => open({ sheet: 'fund' })}><ArrowLeftRight />Add or take out money</Button>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4.5 xl:grid-cols-4">
          {[
            { name: 'Sales this month', value: s.month_total, note: `${s.month_qty} item${s.month_qty === 1 ? '' : 's'}` },
            { name: 'Profit this month', value: s.month_profit, note: 'counts unpaid sales' },
            { name: 'Utang to collect', value: s.owed, note: 'Cash you haven’t received yet' },
            { name: 'Puhunan in stock', value: s.stock_value, note: `${s.stock_qty} unsold item${s.stock_qty === 1 ? '' : 's'} at cost` },
          ].map((x) => (
            <div key={x.name} className="min-w-0 border-l-3 pl-3.5">
              <dt className="text-[0.92rem] text-muted-foreground">{x.name}</dt>
              <dd className={cn('text-[1.45rem] leading-snug font-bold tracking-[-0.02em] wrap-anywhere', x.value < 0 && 'text-destructive')}>
                <Count value={x.value} format={peso} /><small>{x.note}</small>
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-2 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Card className="lg:row-span-2">
          <CardHeader>
            <CardTitle>Ready to sell</CardTitle>
            <ToggleGroup label="Which flavors" options={{ top: 'Top flavors', low: `Low or out (${needs.length})` }} value={attention ? 'low' : 'top'} onChange={(v) => setAttention(v === 'low')} />
          </CardHeader>
          <ul className="divide-y">
            <AnimatePresence mode="popLayout" initial={false}>
              {stock.map((p) => (
                <motion.li key={p.id} layout className={cn(item, 'bg-card')} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }}
                  transition={{ type: 'spring', duration: 0.4, bounce: 0.1 }}>
                  <Tag name={p.brand} tone={data.brands.findIndex((b) => b.id === p.brand_id)} />
                  <span className="min-w-0 flex-1 font-[650] wrap-anywhere">{p.name}<small>{p.brand}</small></span>
                  <span className={cn('text-[0.92rem] font-[650] whitespace-nowrap', p.on_hand === 0 ? 'text-owed' : p.on_hand <= 2 && 'text-[#8a5200]')}>
                    {p.on_hand ? `${p.on_hand} left` : data.holds.some((h) => h.product_id === p.id) ? 'Reserved' : 'Sold out'}
                  </span>
                  <span className="w-17 text-right tabular-nums max-xs:hidden">{peso(p.price)}</span>
                  {p.on_hand
                    ? <Button variant="secondary" size="sm" className="min-w-19" onClick={() => open({ sheet: 'sell', product: p })} aria-label={`Sell ${p.brand} ${p.name}`}>Sell</Button>
                    : <Button variant="ghost" size="sm" className="min-w-19" onClick={() => open({ sheet: 'restock', brandId: p.brand_id })} aria-label={`Restock ${p.brand}`}>Restock</Button>}
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          {!stock.length && <Empty>{attention ? 'Every flavor has more than two left.' : 'Nothing here yet. Press Restock to add your first items.'}</Empty>}
          <a className={more} href="#stock">See all stock</a>
        </Card>

        <Card>
          <CardTitle>Best sellers this month</CardTitle>
          <RankBars hue="grape" format={String} rows={topBy(month, 'product')} empty={records.items ? 'No sales yet this month.' : 'Loading…'} />
        </Card>

        <Card>
          <CardTitle>Busiest days this month</CardTitle>
          <Plot shape="group" height={230} whole label="Items sold by day of the week this month" x={weekdays}
            series={[{ name: 'sold', hue: 'mango', values: byWeekday(month) }]} format={String} />
        </Card>

        <Card>
          <CardTitle>Stock left by brand</CardTitle>
          <RankBars hue="mint" format={(n) => `${n}`} rows={brandStock} empty="No brands yet." />
        </Card>

        <Card>
          <CardHeader><CardTitle>Who owes you</CardTitle><a className={more} href="#utang">See all</a></CardHeader>
          <ul className="divide-y">
            {people.slice(0, 5).map(({ name, sales, total }) => (
              <li key={name} className={item}>
                <Tag person name={name} />
                <span className="min-w-0 flex-1 font-[650] wrap-anywhere">{name}<small>{peso(total)}</small></span>
                <Button variant="secondary" size="sm" onClick={() => open({ sheet: 'pay', sales })} aria-label={`Collect from ${name}`}>Collect</Button>
              </li>
            ))}
          </ul>
          {!people.length && <Empty>Nobody owes you anything.</Empty>}
        </Card>
      </div>

      <AnimatePresence>
        {picking > 0 && (
          <Dialog key={picking} onClose={stopPicking}>
            <header className="flex items-center justify-between gap-4 pt-4 pr-3.5 pb-2.5 pl-5">
              <DialogTitle>What did you sell?</DialogTitle>
              <Button variant="ghost" size="icon" aria-label="Close" onClick={stopPicking}><X /></Button>
            </header>
            <label className="relative mx-5 mt-1.5 mb-3 block">
              <Search className="absolute top-3 left-3 size-5 text-muted-foreground" />
              <Input type="search" autoFocus placeholder="Search brand or flavor" aria-label="Search brand or flavor" className="pl-10" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <div className="min-h-0 flex-1 divide-y overflow-y-auto px-5 pb-4.5 md:min-h-90">
              {choices.map((p) => (
                <button key={p.id} className="group flex min-h-[62px] w-full cursor-pointer items-center gap-3 px-1 text-left font-[650] outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset"
                  onClick={() => { stopPicking(); open({ sheet: 'sell', product: p }) }}>
                  <Tag name={p.brand} tone={data.brands.findIndex((b) => b.id === p.brand_id)} />
                  <span className="min-w-0 flex-1 wrap-anywhere">{p.name}<small>{p.brand}, {p.on_hand} left</small></span>
                  {peso(p.price)}
                  <ArrowRight className="size-[18px] transition-transform group-hover:translate-x-1" />
                </button>
              ))}
              {!choices.length && <Empty>{query ? 'Nothing in stock matches.' : 'Nothing in stock. Restock first.'}</Empty>}
            </div>
          </Dialog>
        )}
      </AnimatePresence>
    </>
  )
}
