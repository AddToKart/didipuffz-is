import type { Batch } from './api'

const format = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 0, maximumFractionDigits: 2 })
export const peso = (n: number) => format.format(n)

export const round = (n: number) => Math.round(n * 100) / 100

/** Reads a typed amount. Returns null when it is empty or not a valid amount. */
export function parseAmount(text: string): number | null {
  const clean = text.replaceAll(',', '').trim()
  return /^\d+(\.\d{0,2})?$/.test(clean) ? Number(clean) : null
}

/** Puhunan of the next `qty` pieces, oldest first. A preview; the database computes the real one. */
export function nextCost(batches: Batch[], qty: number) {
  let cost = 0
  for (const b of batches) {
    const take = Math.min(qty, b.remaining)
    cost += take * b.unit_cost
    qty -= take
    if (qty === 0) break
  }
  return round(cost)
}

/** A payment returns puhunan first; anything above that is tubo. */
export function split(total: number, cost: number, paid: number) {
  const capital = Math.min(paid, cost)
  return { capital, profit: round(paid - capital), owed: round(total - paid) }
}

/** Pays from puhunan first, then optionally tubo, and the rest is new money. */
export function fundRestock(total: number, capital: number, profit: number, useProfit: boolean) {
  const fromCapital = Math.min(total, Math.max(capital, 0))
  const short = round(total - fromCapital)
  const fromProfit = useProfit ? Math.min(short, Math.max(profit, 0)) : 0
  return { fromCapital, fromProfit, newMoney: round(short - fromProfit), short }
}
