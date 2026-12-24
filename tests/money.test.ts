import { describe, expect, test } from 'vitest'
import { fundRestock, nextCost, parseAmount, split } from '../src/lib/money'
import { signedTicks, ticks } from '../src/lib/chart'

describe('peso amounts and sale previews', () => {
  test('accepts valid currency grouping and rejects malformed input', () => {
    expect(parseAmount('1,500.05')).toBe(1500.05)
    expect(parseAmount('1500.05')).toBe(1500.05)
    for (const amount of ['100,50', '1,2,3', ',100', '100,', '100.005', '-10', '1e3', '']) {
      expect(parseAmount(amount), amount).toBeNull()
    }
  })

  test('uses per-batch centavos, including pickup-cost remainder', () => {
    const batch = (remaining: number, unit_cost: number) => ({ product_id: 'mango', remaining, unit_cost })
    const cost = nextCost([batch(1, 100.01), batch(2, 168.46), batch(1, 168.45)], 3)
    expect(cost).toBe(436.93)
    expect(split(550.03, cost, 200.01)).toEqual({ capital: 200.01, profit: 0, owed: 350.02 })
    expect(split(550.03, cost, 550.03)).toEqual({ capital: 436.93, profit: 113.1, owed: 0 })
  })
})

test('a monthly loss extends the chart below zero without hiding the stock cost', () => {
  const axis = signedTicks(-10.01, 100.01)
  expect(axis[0]!).toBeLessThanOrEqual(-10.01)
  expect(axis.at(-1)!).toBeGreaterThanOrEqual(100.01)
  expect(axis).toContain(0)
  expect(new Set(axis.slice(1).map((value, i) => value - axis[i]!)).size).toBe(1)
  expect(signedTicks(0, 100.01)).toEqual(ticks(100.01))
})

describe('restock funding previews', () => {
  test('keeps the cost and the three cash sources exact to the centavo', () => {
    expect(fundRestock(505.37, 200.01, 250.02, 'capital')).toEqual({
      fromCapital: 200.01,
      fromProfit: 0,
      newMoney: 305.36,
      valid: true,
    })
    expect(fundRestock(505.37, 200.01, 250.02, 'capital_then_profit')).toEqual({
      fromCapital: 200.01,
      fromProfit: 250.02,
      newMoney: 55.34,
      valid: true,
    })
    expect(fundRestock(505.37, 200.01, 600.02, 'profit_first')).toEqual({
      fromCapital: 0,
      fromProfit: 505.37,
      newMoney: 0,
      valid: true,
    })
    expect(fundRestock(505.37, 200.01, 600.02, 'personal')).toEqual({
      fromCapital: 0,
      fromProfit: 0,
      newMoney: 505.37,
      valid: true,
    })
    expect(fundRestock(505.37, 200.01, 600.02, 'custom', 0.01, 505.36)).toEqual({
      fromCapital: 0.01,
      fromProfit: 505.36,
      newMoney: 0,
      valid: true,
    })
    expect(fundRestock(505.37, 200.01, 600.02, 'custom', 0.02, 505.36).valid).toBe(false)
    expect(fundRestock(505.37, 200.01, 250.02, 'custom', 200.02, 250.02).valid).toBe(false)
  })
})
