import type { Activity, ItemSale } from './api'
import { round } from './money.ts'

export const localDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
export const currentPeriod = () => localDate.format(new Date()).slice(0, 7)
export function monthName(period: string, short = false) {
  return new Date(period + '-01T00:00:00Z').toLocaleDateString('en-US', {
    month: short ? 'short' : 'long',
    year: short ? undefined : 'numeric',
    timeZone: 'UTC',
  })
}
export function shift(period: string, steps: number) {
  const date = new Date(period + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + steps)
  return date.toISOString().slice(0, 7)
}

export function monthly(rows: Activity[], today = currentPeriod()) {
  const groups = Map.groupBy(rows, (r) => r.period)
  const first = [today, ...groups.keys()].sort()[0]!
  const result = []
  for (let period = first; period <= today; period = shift(period, 1)) {
    const live = (groups.get(period) ?? []).filter((r) => !r.voided_at)
    const sum = (get: (r: Activity) => number) => round(live.reduce((n, r) => n + get(r), 0))
    result.push({
      period,
      tubo: sum((r) => r.collected_profit),
      sales: sum((r) => r.sales_total),
      earned: sum((r) => r.sales_total - r.cost_sold),
      sold: sum((r) => r.units_sold),
      restocked: sum((r) => r.units_in),
      cost: sum((r) => r.cost_sold),
      discount: sum((r) => r.discounts),
      purchases: sum((r) => r.purchase_cost),
      cash: sum((r) => r.amount),
    })
  }
  return result
}
export type Month = ReturnType<typeof monthly>[number]

/** Last month cut at today's date, so an unfinished month is compared fairly. A finished month compares in full. */
export function before(rows: Activity[], period: string, today = localDate.format(new Date())) {
  const prev = shift(period, -1)
  const day = period === today.slice(0, 7) ? today.slice(8) : '31'
  return monthly(
    rows.filter((r) => r.period === prev && localDate.format(new Date(r.created_at)).slice(8) <= day),
    prev,
  )[0]!
}

const DAY = 86_400_000
/** Manila calendar dates, oldest first, ending today. */
export function lastDays(count: number, now = Date.now()) {
  return Array.from({ length: count }, (_, i) => localDate.format(now - (count - 1 - i) * DAY))
}
export const dayName = (date: string, weekday = false) =>
  new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', {
    weekday: weekday ? 'short' : undefined,
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })

export function tuboByDay(rows: Activity[]) {
  const days = new Map<string, number>()
  for (const r of rows) {
    if (r.voided_at || !r.collected_profit) continue
    const day = localDate.format(new Date(r.created_at))
    days.set(day, round((days.get(day) ?? 0) + r.collected_profit))
  }
  return days
}

/** Running total of tubo for each day of a month. Days still ahead are null. */
export function buildUp(byDay: Map<string, number>, period: string, today = localDate.format(new Date())) {
  const [year, month] = period.split('-').map(Number)
  let total = 0
  return Array.from({ length: new Date(Date.UTC(year!, month!, 0)).getUTCDate() }, (_, i) => {
    const day = `${period}-${String(i + 1).padStart(2, '0')}`
    if (day > today) return null
    return (total = round(total + (byDay.get(day) ?? 0)))
  })
}

export const inPeriod = (items: ItemSale[], period: string) =>
  items.filter((s) => localDate.format(new Date(s.created_at)).startsWith(period))

export function topBy(items: ItemSale[], by: 'product' | 'brand', limit = 6) {
  const groups = Map.groupBy(items, (s) => (by === 'brand' ? s.brand : `${s.product}\n${s.brand}`))
  return [...groups]
    .map(([key, sales]) => {
      const [name, note] = key.split('\n')
      return { name: name!, note, value: sales.reduce((n, s) => n + s.qty, 0) }
    })
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    .slice(0, limit)
}

export const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export function byWeekday(items: ItemSale[]) {
  const totals = weekdays.map(() => 0)
  for (const s of items) {
    const day = new Date(localDate.format(new Date(s.created_at)) + 'T00:00:00Z').getUTCDay()
    totals[(day + 6) % 7]! += s.qty
  }
  return totals
}

export async function exportReport(months: Month[], rows: Activity[], scope: string) {
  const { default: write } = await import('write-excel-file/browser')
  function sheet(sheet: string, labels: string[], data: (number | string | null)[][]) {
    return {
      sheet,
      stickyRowsCount: 1,
      columns: labels.map((l, i) => ({
        width: Math.max(l.length + 5, sheet === 'Transactions' && [3, 4].includes(i) ? 46 : 18),
      })),
      data: [
        labels.map((value) => ({
          value,
          fontWeight: 'bold' as const,
          backgroundColor: '#4A1A6B',
          color: '#FFFFFF',
        })),
        ...data,
      ],
    }
  }
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  await write([
    sheet(
      'Monthly',
      [
        'Month',
        'Collected tubo PHP',
        'Sales PHP',
        'Cost sold PHP',
        'Gross profit PHP',
        'Units sold',
        'Restocked',
        'Purchase cost PHP',
        'Discounts PHP',
        'Cash change PHP',
      ],
      months.map((m) => [
        m.period,
        m.tubo,
        m.sales,
        m.cost,
        m.earned,
        m.sold,
        m.restocked,
        m.purchases,
        m.discount,
        m.cash,
      ]),
    ),
    sheet(
      'Transactions',
      [
        'Manila date',
        'Time',
        'Type',
        'Transaction',
        'Details',
        'Status',
        'Cash change PHP',
        'Collected tubo PHP',
        'Sales PHP',
        'Cost sold PHP',
        'Units sold',
        'Restocked',
        'Purchase cost PHP',
        'Discounts PHP',
        'Current balance PHP',
        'ID',
      ],
      rows.map((r) => [
        localDate.format(new Date(r.created_at)),
        clock.format(new Date(r.created_at)),
        r.kind,
        r.title,
        r.detail,
        r.voided_at ? 'Undone' : 'Active',
        ...[
          r.amount,
          r.collected_profit,
          r.sales_total,
          r.cost_sold,
          r.units_sold,
          r.units_in,
          r.purchase_cost,
          r.discounts,
          r.balance,
        ].map((v) => (r.voided_at ? null : v)),
        r.id,
      ]),
    ),
  ]).toFile('Didipuffz-' + scope + '.xlsx')
}
