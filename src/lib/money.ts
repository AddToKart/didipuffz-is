import type { Batch } from './api'

const format = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 0, maximumFractionDigits: 2 })
export const peso = (n: number) => format.format(n)

export const round = (n: number) => Math.round(n * 100) / 100

/** Reads a typed amount. Returns null when it is empty or not a valid amount. */
export function parseAmount(text: string): number | null {
  const value = text.trim()
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?$/.test(value)) return null
  const amount = Number(value.replaceAll(',', ''))
  return Number.isSafeInteger(Math.round(amount * 100)) ? amount : null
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

export type Funding = 'capital' | 'capital_then_profit' | 'profit_first' | 'personal' | 'custom'

export function fundRestock(total: number, capital: number, profit: number, source: Funding,
  customCapital = 0, customProfit = 0) {
  const availableCapital = Math.max(capital, 0)
  const availableProfit = Math.max(profit, 0)
  let fromCapital = 0
  let fromProfit = 0
  switch (source) {
    case 'capital':
      fromCapital = Math.min(total, availableCapital)
      break
    case 'capital_then_profit':
      fromCapital = Math.min(total, availableCapital)
      fromProfit = Math.min(round(total - fromCapital), availableProfit)
      break
    case 'profit_first':
      fromProfit = Math.min(total, availableProfit)
      fromCapital = Math.min(round(total - fromProfit), availableCapital)
      break
    case 'custom':
      fromCapital = customCapital
      fromProfit = customProfit
      break
  }
  const newMoney = round(total - fromCapital - fromProfit)
  const valid = newMoney >= 0 && fromCapital <= availableCapital && fromProfit <= availableProfit
  return { fromCapital, fromProfit, newMoney, valid }
}
