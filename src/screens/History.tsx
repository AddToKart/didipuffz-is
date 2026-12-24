import { useEffect, useMemo, useState } from 'react'
import { currentPeriod, localDate, monthly } from '../lib/reports'
import { MonthlyReport } from './MonthlyReport'
import type { Records } from '../App'
import { demo, voidEntry, type Activity } from '../lib/api'
import { peso } from '../lib/money'
import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Empty, Sheet } from '../ui'
import { PackageMinus, PackagePlus, Receipt, Wallet, HandCoins } from 'lucide-react'

const events = { sale: <Receipt />, payment: <HandCoins />, fund: <Wallet />, restock: <PackagePlus />, removal: <PackageMinus /> }

const PAGE = 30
const day = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})
const time = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })

const consequence = {
  sale: 'Undo reverses the whole sale or opening debt and all its payments. Sold items return to stock.',
  payment: 'This reverses the whole payment across all affected balances.',
  restock: 'These items leave your stock, and any puhunan or tubo used goes back to your cash.',
  fund: 'This reverses the cash entry, including both sides of a cash count adjustment.',
  removal: 'The items and their flavor go back to Stock. Cancelled reservations stay cancelled.',
}

export function History({ records, done }: { records: Records; done: (m: string) => Promise<void> }) {
  const { rows, items, error } = records
  const [limit, setLimit] = useState(PAGE)
  const [undo, setUndo] = useState<Activity | null>(null)

  const [selected, setSelected] = useState(currentPeriod)
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [allDates, setAllDates] = useState(false)
  const old = !!rows?.length && !rows[0]?.period
  const months = useMemo(() => monthly(old ? [] : (rows ?? [])), [old, rows])
  useEffect(() => setLimit(PAGE), [selected, search, filter, allDates])

  const matches = (rows ?? []).filter(
    (r) =>
      (old || allDates || r.period === selected) &&
      (filter === 'all' || r.kind === filter) &&
      (r.title + ' ' + (r.detail ?? '')).toLowerCase().includes(search.trim().toLowerCase()),
  )
  const days = [...Map.groupBy(matches.slice(0, limit), (r) => day.format(new Date(r.created_at)) + (r.period?.slice(0, 4) === currentPeriod().slice(0, 4) ? '' : ', ' + localDate.format(new Date(r.created_at)).slice(0, 4)))]
  return (
    <>
      {rows && !old && (
        <MonthlyReport
          rows={rows}
          items={items ?? []}
          months={months}
          selected={selected}
          select={(p) => {
            setSelected(p)
            setAllDates(false)
          }}
        />
      )}
      {old && (
        <p className="border-l-3 border-chart-3 pl-3">
          {demo
            ? 'This demo predates reports. Start a new demo to see charts.'
            : 'Run migration 0003_reports.sql to enable monthly reporting.'}
        </p>
      )}
      {error && (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      )}
      {!rows && !error && <Skeleton role="status" aria-label="Loading" className="-mx-gutter -mt-5 h-140 rounded-none md:-mt-7" />}
      {rows && (
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 md:grid-cols-[minmax(0,1fr)_minmax(160px,320px)_190px_auto]">
          <div className="max-md:col-span-full">
            <h2>Transaction log</h2>
            <small>
              {matches.length} {matches.length === 1 ? 'entry' : 'entries'}. Amounts show cash in and out.
            </small>
          </div>
          <Input
            className="max-md:col-span-full"
            type="search"
            aria-label="Search transactions"
            placeholder="Find a buyer or item"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <NativeSelect aria-label="Transaction type" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All types</option>
            <option value="sale">Sales & opening debts</option>
            <option value="payment">Payments</option>
            <option value="restock">Stock entries</option>
            <option value="removal">Removed stock &amp; personal use</option>
            <option value="fund">Cash adjustments</option>
          </NativeSelect>
          {!old && (
            <label className="flex min-h-11 items-center gap-2.5">
              <Checkbox checked={allDates} onCheckedChange={(v) => setAllDates(v === true)} />
              All dates
            </label>
          )}
        </div>
      )}
      {rows && !matches.length && <Empty>No matching transactions.</Empty>}
      <div className="divide-y rounded-2xl bg-card px-5 py-1.5 empty:hidden">
        {days.map(([d, list]) => (
          <motion.section key={d} className="grid grid-cols-[minmax(0,1fr)] py-3.5 lg:grid-cols-[180px_minmax(0,1fr)] lg:gap-6"
            initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }} transition={{ duration: 0.3 }}>
            <header className="flex items-baseline justify-between gap-4 lg:flex-col lg:justify-start lg:gap-0 lg:pt-4">
              <h3>{d}</h3>
              {(() => {
                const tubo = list.reduce((n, r) => n + (r.voided_at ? 0 : r.collected_profit), 0)
                return tubo !== 0 && <small>Tubo {peso(tubo)}</small>
              })()}
            </header>
            <ul>
              {list.map((r) => (
                <li key={r.id} className="flex min-h-14 items-center gap-3">
                  <span className="grid size-[38px] flex-none place-items-center rounded-[11px] bg-accent text-primary max-xs:hidden [&_svg]:size-[18px]" aria-hidden="true">
                    {events[r.kind]}
                  </span>
                  <span className={cn('min-w-0 flex-1 font-semibold wrap-anywhere lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:items-center lg:gap-6', r.voided_at && 'text-muted-foreground line-through')}>
                    {r.title}
                    <small>
                      {[
                        time.format(new Date(r.created_at)),
                        r.detail,
                        !!r.collected_profit && 'tubo ' + peso(r.collected_profit),
                        r.profit !== null && r.profit !== r.collected_profit && `profit ${peso(r.profit)}`,
                        r.balance !== null && r.balance > 0 && !r.voided_at && `${peso(r.balance)} unpaid`,
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </small>
                  </span>
                  <span
                    className={cn('min-w-18 text-right font-bold whitespace-nowrap tabular-nums', r.voided_at ? 'text-muted-foreground line-through' : r.amount > 0 && 'text-gain')}
                  >
                    {r.amount > 0 ? '+' : ''}
                    {peso(r.amount)}
                  </span>
                  {r.voided_at ? (
                    <span className="px-2.5 text-[0.9rem] text-muted-foreground">Undone</span>
                  ) : (
                    <Button variant="ghost" size="sm" onClick={() => setUndo(r)} aria-label={`Undo ${r.title}`}>
                      Undo
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </motion.section>
        ))}
        {matches.length > limit && <Button variant="outline" className="my-3" onClick={() => setLimit(limit + PAGE)}>Show older</Button>}
      </div>
      <AnimatePresence>
      {undo && (
        <Sheet
          key={undo.id}
          title="Undo this?"
          submit="Undo"
          danger
          onClose={() => setUndo(null)}
          onSubmit={async () => {
            await voidEntry(undo.kind, undo.id)
            setUndo(null)
            await done('Undone')
          }}
        >
          <p>
            <strong>{undo.title}</strong>{undo.amount !== 0 && `, ${peso(Math.abs(undo.amount))}`}
          </p>
          <p>{consequence[undo.kind]} It stays in the history, marked as undone.</p>
        </Sheet>
      )}
      </AnimatePresence>
    </>
  )
}
