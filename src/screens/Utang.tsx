import { RankBars } from '../charts'
import { motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import type { Open } from '../App'
import type { Snapshot } from '../lib/api'
import { peso, round } from '../lib/money'
import { Count } from '../motion'
import { Empty, Tag } from '../ui'

const day = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })

export function Utang({ data, open }: { data: Snapshot; open: (o: Open) => void }) {
  const people = [...Map.groupBy(data.unpaid, (s) => s.buyer)]
    .map(([name, sales]) => ({ name, sales, total: round(sales.reduce((n, s) => n + s.balance, 0)) }))
    .sort((a, b) => b.total - a.total)

  const age = [
    { name: 'Less than a week', from: 0, to: 7 },
    { name: '1 to 4 weeks', from: 7, to: 28 },
    { name: 'Over 4 weeks', from: 28, to: Infinity },
  ].map(({ name, from, to }) => ({
    name,
    value: round(
      data.unpaid.reduce((n, s) => {
        const days = Math.max(0, (Date.now() - Date.parse(s.created_at)) / 86_400_000)
        return days >= from && days < to ? n + s.balance : n
      }, 0),
    ),
  }))

  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="mr-auto">Utang</h1>
        <strong className="font-display text-[1.6rem] tracking-[-0.03em]"><Count value={data.summary.owed} format={peso} /></strong>
      </div>
      {people.length === 0 && <Empty>Nobody owes anything. Unpaid sales will show up here.</Empty>}
      {people.length > 0 && (
        <div className="grid gap-5 md:grid-cols-2">
          <Card>
            <CardTitle>Who owes the most</CardTitle>
            <RankBars
              hue="lychee"
              format={peso}
              rows={people.slice(0, 5).map((p) => ({ name: p.name, value: p.total }))}
              empty=""
            />
          </Card>
          <Card>
            <CardTitle>How long it has been unpaid</CardTitle>
            <RankBars hue="mango" format={peso} rows={age} empty="" />
          </Card>
        </div>
      )}
      <div className="grid items-start gap-5 md:grid-cols-[repeat(auto-fill,minmax(340px,1fr))]">
        {people.map((p) => (
          <motion.section layout="position" key={p.name} className="overflow-hidden rounded-2xl bg-card" transition={{ type: 'spring', duration: 0.45, bounce: 0.1 }}>
            <header className="flex flex-wrap items-center gap-1.5 px-4.5 pt-4 pb-3">
              <h2 className="flex min-w-0 flex-1 items-center gap-3 wrap-anywhere">
                <Tag person name={p.name} />
                {p.name}
              </h2>
              <p className="text-[0.92rem] text-muted-foreground">owes {peso(p.total)}</p>
            </header>
            {p.sales.length > 1 && (
              <Button variant="outline" className="mx-4.5 mb-3.5" onClick={() => open({ sheet: 'pay', sales: p.sales })}>
                Record payment across sales
              </Button>
            )}
            <ul>
              {p.sales.map((s) => (
                <li key={s.id} className="flex min-h-15 items-center gap-2 border-t py-1.5 pr-3.5 pl-4.5 max-xs:flex-wrap">
                  <span className="min-w-20 flex-1 font-semibold wrap-anywhere">
                    {s.brand} {s.product}
                    {s.brand && s.qty > 1 && ` x${s.qty}`}
                    <small>
                      {day.format(new Date(s.created_at))}
                      {s.paid > 0 && `, paid ${peso(s.paid)} of ${peso(s.total)}`}
                    </small>
                  </span>
                  <span className="font-bold whitespace-nowrap tabular-nums">{peso(s.balance)}</span>
                  <Button
                    variant="secondary" size="sm"
                    onClick={() => open({ sheet: 'pay', sales: [s] })}
                    aria-label={`Record payment from ${p.name} for ${s.product}`}
                  >
                    Record payment
                  </Button>
                </li>
              ))}
            </ul>
          </motion.section>
        ))}
      </div>
    </>
  )
}
