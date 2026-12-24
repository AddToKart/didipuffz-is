import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, TrendingDown, TrendingUp } from 'lucide-react'
import { cn } from 'cn'
import { motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { NativeSelect } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleGroup } from '@/components/ui/toggle-group'
import { Count } from '../motion'
import { Legend, Plot, RankBars, type Series } from '../charts'
import type { Activity, ItemSale } from '../lib/api'
import { peso, round } from '../lib/money'
import { before, buildUp, byWeekday, dayName, exportReport, inPeriod, localDate, monthName, topBy, tuboByDay, weekdays, type Month } from '../lib/reports'

const metrics = { tubo: 'Tubo', sales: 'Sales', sold: 'Items sold', restocked: 'Restocked' } as const
const captions = { tubo: 'tubo collected', sales: 'in sales', sold: 'items sold', restocked: 'items restocked' } as const
type Metric = keyof typeof metrics
const PAGE = 12
const daysIn = (period: string) => new Date(Date.UTC(+period.slice(0, 4), +period.slice(5), 0)).getUTCDate()
const ordinal = (n: number) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'))

export function MonthlyReport({ months, rows, items, selected, select }: {
  months: Month[]
  rows: Activity[]
  items: ItemSale[]
  selected: string
  select: (period: string) => void
}) {
  const [metric, setMetric] = useState<Metric>('tubo')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const last = months.length - 1
  const found = months.findIndex((m) => m.period === selected)
  const index = found < 0 ? last : found
  const m = months[index]!, prev = months[index - 1]
  // Show the 12 months ending at the newest page that contains the chosen month.
  const end = last - Math.floor((last - index) / PAGE) * PAGE
  const start = Math.max(0, end - PAGE + 1)
  const shown = months.slice(start, end + 1)
  const names = shown.map((s) => monthName(s.period, true) + (s.period.endsWith('-01') ? ' ' + s.period.slice(0, 4) : ''))
  const titles = shown.map((s) => monthName(s.period))
  const format = (n: number) => (metric === 'sold' || metric === 'restocked' ? n.toLocaleString('en') : peso(n))
  const pick = (i: number) => select(shown[i]!.period)
  const now = index === last
  // An unfinished month is measured against the same days of the month before.
  const past = useMemo(() => (prev ? before(rows, m.period) : null), [rows, prev, m.period])
  const diff = past ? round(m[metric] - past[metric]) : 0
  const today = Number(localDate.format(new Date()).slice(8))
  const length = daysIn(m.period)
  const elapsed = now ? today : length
  const span = prev && monthName(prev.period, true) + (now && today < daysIn(prev.period) ? ` 1 to ${today}` : '')
  const place = months.filter((x) => x[metric] > m[metric]).length
  const pace = now && today >= 5 && today < length && m[metric] > 0 ? Math.round((m[metric] / today) * length) : 0

  const byDay = useMemo(() => tuboByDay(rows), [rows])
  const month = useMemo(() => inPeriod(items, m.period), [items, m.period])
  const best = [...byDay].filter(([d]) => d.startsWith(m.period)).sort((a, b) => b[1] - a[1])[0]
  const per = (a: number, b: number) => (b ? Math.round(a / b) : null)
  const count = (n: number) => n.toLocaleString('en')
  const scores: { name: string; value: number | null; was?: number | null; format: (n: number) => string }[] = [
    { name: 'Sales', value: m.sales, was: past?.sales, format: peso },
    { name: 'Items sold', value: m.sold, was: past?.sold, format: count },
    { name: 'Profit per item', value: per(m.earned, m.sold), was: past && per(past.earned, past.sold), format: peso },
    { name: 'Profit in every ₱100 sold', value: per(m.earned * 100, m.sales), was: past && per(past.earned * 100, past.sales), format: peso },
    { name: 'Average tubo a day', value: per(m.tubo, elapsed), was: past && per(past.tubo, now ? Math.min(today, daysIn(past.period)) : daysIn(past.period)), format: peso },
  ]
  const record = Math.max(...months.map((x) => x.tubo))
  const race: Series[] = [
    ...(prev ? [{ name: monthName(prev.period, true), hue: 'ghost' as const, values: buildUp(byDay, prev.period) }] : []),
    { name: monthName(m.period, true), hue: 'mint', values: buildUp(byDay, m.period) },
  ]
  const days = Array.from({ length: Math.max(...race.map((r) => r.values.length)) }, (_, i) => String(i + 1))
  const split: Series[] = [
    { name: 'Puhunan', hue: 'grape', values: shown.map((s) => s.cost) },
    { name: 'Gross profit', hue: 'mint', values: shown.map((s) => s.earned >= 0 ? s.earned : null) },
    ...(shown.some((s) => s.earned < 0)
      ? [{ name: 'Gross loss', hue: 'lychee' as const, values: shown.map((s) => s.earned < 0 ? s.earned : null) }]
      : []),
  ]
  const flow: Series[] = [
    { name: 'Restocked', hue: 'mango', values: shown.map((s) => s.restocked) },
    { name: 'Sold', hue: 'grape', values: shown.map((s) => s.sold) },
  ]

  async function download(every: boolean) {
    setBusy(true)
    setError('')
    try {
      await exportReport(every ? months : [m], every ? rows : rows.filter((r) => r.period === m.period), every ? 'all-months' : m.period)
    } catch (e) {
      setError('Export failed. ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <section className="-mx-gutter -mt-5 grid grid-cols-[minmax(0,1fr)] bg-berry px-gutter pt-5 text-white [--chart-4:var(--mango)] [--ring:var(--mango)] md:-mt-7 md:pt-7">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="mr-auto max-xs:basis-full">History</h1>
          <div className="flex gap-1.5 max-xs:basis-full">
            <Button variant="glass" size="icon" aria-label="Previous month" disabled={index === 0} onClick={() => select(months[index - 1]!.period)}><ChevronLeft /></Button>
            <NativeSelect aria-label="Month" className="font-[650] max-xs:flex-1" value={m.period} onChange={(e) => select(e.target.value)}>
              {months.toReversed().map((x) => <option key={x.period} value={x.period}>{monthName(x.period)}</option>)}
            </NativeSelect>
            <Button variant="glass" size="icon" aria-label="Next month" disabled={now} onClick={() => select(months[index + 1]!.period)}><ChevronRight /></Button>
          </div>
          <Button variant="glass" className="max-xs:flex-1 max-xs:px-2" disabled={busy} onClick={() => download(false)}><Download />Export month</Button>
          <Button variant="glass" className="max-xs:flex-1 max-xs:px-2" disabled={busy} onClick={() => download(true)}><Download />{busy ? 'Preparing…' : 'Export all'}</Button>
        </div>
        {error && <p className="text-[#ffc2cf]" role="alert">{error}</p>}
        <div className="mt-5 flex flex-wrap items-end gap-x-9 gap-y-3 text-[#dccbe9] md:mt-7 [&_b]:block [&_b]:text-white [&_p]:text-[1.05rem] [&_p]:leading-snug">
          <strong data-slot="figure" className="font-display text-[clamp(2.6rem,6.2vw,5.6rem)] leading-none font-bold tracking-[-0.05em] text-mango"><Count value={m[metric]} format={format} /></strong>
          <p>
            <b>{captions[metric]} in {monthName(m.period)}{now && ' so far'}</b>
            {past && (diff === 0 ? `Same as ${span}` : `${format(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${span}`)}
            {past && diff !== 0 && past[metric] > 0 && ` (${Math.round((Math.abs(diff) / past[metric]) * 100)}%)`}
          </p>
          {metric !== 'restocked' && m[metric] > 0 && months.length > 1 && (
            <p>
              <b>{place === 0 ? 'Best month yet' : place === last ? `Lowest of ${months.length} months` : `${ordinal(place + 1)} best of ${months.length} months`}</b>
              {pace > 0 && `At this pace, about ${format(pace)} by ${monthName(m.period, true)} ${length}`}
            </p>
          )}
        </div>
        <ToggleGroup label="What to chart" options={metrics} value={metric} onChange={setMetric} className="mt-5 justify-self-start bg-white/12 max-xs:[&_button]:px-2.5" pill="bg-white" chosen="text-foreground" />
        <Plot className="-mx-gutter mt-1" shape="wave" bleed labelled height={300} label={`${metrics[metric]} by month`} x={names} titles={titles}
          whole={metric === 'sold' || metric === 'restocked'} format={format} selected={index - start} onSelect={pick}
          series={[{ name: captions[metric], hue: 'mango', values: shown.map((s) => s[metric]) }]} />
      </section>

      <section className="-mx-gutter -mt-5 grid gap-4.5 bg-card px-gutter py-6 md:-mt-6">
        <h2 className="flex flex-wrap items-baseline gap-x-3">{monthName(m.period, true)} performance{span && <small>Compared with {span}</small>}</h2>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-3 lg:grid-cols-[repeat(6,auto)] lg:justify-between [&_dt]:flex-1 [&_dt]:text-[0.92rem] [&_dt]:text-muted-foreground">
          {scores.map((s) => {
            const change = s.value === null || s.was == null ? null : round(s.value - s.was)
            return (
              <div key={s.name} className="flex flex-col">
                <dt>{s.name}</dt>
                <dd className="text-[1.6rem] leading-[1.3] font-bold tracking-[-0.02em]">{s.value === null ? 'None yet' : <Count value={s.value} format={s.format} />}</dd>
                {change !== null && (
                  <dd className={cn('flex min-h-6 items-center gap-1.5 text-[0.92rem] font-bold', change > 0 ? 'text-gain' : change < 0 ? 'text-owed' : 'text-muted-foreground')}>
                    {change > 0 ? <TrendingUp size={16} /> : change < 0 && <TrendingDown size={16} />}
                    {change === 0 ? 'No change' : `${s.format(Math.abs(change))} ${change > 0 ? 'up' : 'down'}`}
                  </dd>
                )}
              </div>
            )
          })}
          <div className="flex flex-col">
            <dt>Best day</dt>
            <dd className="text-[1.6rem] leading-[1.3] font-bold tracking-[-0.02em]">{best && best[1] > 0 ? <Count value={best[1]} format={peso} /> : 'None yet'}</dd>
            {best && best[1] > 0 && <dd className="flex min-h-6 items-center gap-1.5 text-[0.92rem] font-bold text-muted-foreground">{dayName(best[0], true)}</dd>}
          </div>
        </dl>
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-6">
        <Card className="lg:col-span-full xl:col-span-4">
          <CardHeader><CardTitle>{prev ? `${monthName(m.period, true)} against ${monthName(prev.period, true)}, day by day` : 'Tubo, day by day'}</CardTitle><Legend line series={race} /></CardHeader>
          <Plot shape="wave" height={320} label="Tubo added up day by day, compared with the month before" x={days}
            titles={days.map((d) => 'By day ' + d)} series={race} format={peso} />
        </Card>

        <Card className="lg:col-span-full xl:col-span-2">
          <CardTitle>{monthName(m.period)}</CardTitle>
          <dl className="divide-y *:flex *:justify-between *:gap-4 *:py-2.5 [&_dd]:font-bold [&_dd]:whitespace-nowrap [&_dd]:tabular-nums">
            <div><dt>Sales</dt><dd>{peso(m.sales)}</dd></div>
            <div><dt>Puhunan of items sold</dt><dd>{peso(m.cost ? -m.cost : 0)}</dd></div>
            <div className="border-t-2 border-t-foreground font-bold"><dt>Profit, counting unpaid</dt><dd className={m.earned < 0 ? 'text-destructive' : undefined}>{peso(m.earned)}</dd></div>
            <div><dt>Discounts given</dt><dd>{peso(m.discount)}</dd></div>
            <div><dt>Spent on restock</dt><dd>{peso(m.purchases)}</dd></div>
            <div className="border-t-2 border-t-foreground font-bold"><dt>Tubo collected</dt><dd className="text-gain">{peso(m.tubo)}</dd></div>
          </dl>
          <details>
            <summary className="font-[650] text-primary">Why are profit and tubo different?</summary>
            <p className="mt-2 max-w-[65ch] text-muted-foreground">
              Tubo counts only money you received. Each payment gives back the puhunan first, and the rest is tubo, in the
              month it was paid. Profit counts a sale in the month you sold it, even if it is still utang.
            </p>
          </details>
        </Card>

        <Card className="lg:col-span-full">
          <CardTitle>Month by month</CardTitle>
          <Table className="text-right text-base tabular-nums">
              <TableHeader><TableRow className="hover:bg-transparent">{['Month', 'Tubo collected', 'Change', 'Sales', 'Profit', 'Sold', 'Restocked'].map((x) => <TableHead key={x} className="px-3.5 text-right text-[0.9rem] font-semibold text-muted-foreground first:pl-0 first:text-left max-xs:px-2.5">{x}</TableHead>)}</TableRow></TableHeader>
              <TableBody className="[&_td]:px-3.5 [&_td]:py-1 max-xs:[&_td]:px-2.5">
                {months.map((x, i) => {
                  // The newest month is unfinished, so it is measured against the same days.
                  const was = i === 0 ? null : i === last ? before(rows, x.period).tubo : months[i - 1]!.tubo
                  const change = was === null ? null : round(x.tubo - was)
                  return (
                    <TableRow key={x.period} className={cn('hover:bg-muted', m === x && 'bg-accent hover:bg-accent')}>
                      <TableCell className="pl-0! text-left"><Button variant="ghost" size="sm" className="hover:bg-transparent hover:underline" onClick={() => select(x.period)}>{monthName(x.period)}</Button></TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-3 md:min-w-[190px]">
                          <i className="h-2.5 flex-1 rounded-r-[5px] bg-muted max-md:hidden">
                            <motion.i className="block h-full rounded-r-[5px] bg-chart-2" initial={{ width: 0 }} whileInView={{ width: `${(Math.max(0, x.tubo) / Math.max(1, record)) * 100}%` }}
                              viewport={{ once: true }} transition={{ duration: 0.7, delay: (last - i) * 0.05, ease: [0.16, 1, 0.3, 1] }} />
                          </i>
                          <b className="min-w-16">{peso(x.tubo)}</b>
                        </div>
                      </TableCell>
                      <TableCell className={change ? (change > 0 ? 'text-gain' : 'text-owed') : undefined}>
                        {change === null ? 'First month' : change === 0 ? 'Same' : (change > 0 ? '+' : '') + peso(change)}
                      </TableCell>
                      <TableCell>{peso(x.sales)}</TableCell><TableCell>{peso(x.earned)}</TableCell><TableCell>{x.sold}</TableCell><TableCell>{x.restocked}</TableCell>
                    </TableRow>
                  )
                }).reverse()}
              </TableBody>
          </Table>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader><CardTitle>Cost, profit and loss</CardTitle><Legend series={split} /></CardHeader>
          <Plot shape="stack" height={250} label="Cost of stock sold and gross profit or loss by month" x={names} titles={titles}
            series={split} format={peso} selected={index - start} onSelect={pick} />
        </Card>
        <Card className="lg:col-span-3">
          <CardHeader><CardTitle>Stock in and out</CardTitle><Legend series={flow} /></CardHeader>
          <Plot shape="group" height={250} whole label="Items restocked and sold by month" x={names} titles={titles}
            series={flow} format={(n) => n.toLocaleString('en')} selected={index - start} onSelect={pick} />
        </Card>

        <Card className="lg:col-span-3 xl:col-span-2">
          <CardTitle>Best sellers</CardTitle>
          <RankBars hue="grape" format={String} rows={topBy(month, 'product')} empty="No sales this month." />
        </Card>
        <Card className="lg:col-span-3 xl:col-span-2">
          <CardTitle>Items sold by brand</CardTitle>
          <RankBars hue="lychee" format={String} rows={topBy(month, 'brand')} empty="No sales this month." />
        </Card>
        <Card className="lg:col-span-full xl:col-span-2">
          <CardTitle>Busiest days</CardTitle>
          <Plot shape="group" height={230} whole label={`Items sold by day of the week in ${monthName(m.period)}`} x={weekdays}
            series={[{ name: 'sold', hue: 'mango', values: byWeekday(month) }]} format={String} />
        </Card>
      </div>
    </>
  )
}
