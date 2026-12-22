import type { Snapshot } from '../lib/api'
import { peso } from '../lib/money'

/** Everything still in stock for these flavors, reserved items included. */
export function leftStock(data: Snapshot, productIds: string[]) {
  const ids = new Set(productIds)
  const batches = data.batches.filter((b) => ids.has(b.product_id))
  return {
    qty: batches.reduce((n, b) => n + b.remaining, 0),
    cost: batches.reduce((n, b) => n + b.remaining * b.unit_cost, 0),
    buyers: [...new Set(data.holds.filter((h) => ids.has(h.product_id)).map((h) => h.buyer))],
  }
}
export type Left = ReturnType<typeof leftStock>

export const removeLabel = (what: string, { qty }: Left) => (qty ? `Remove ${what} and ${qty} item${qty === 1 ? '' : 's'}` : `Remove ${what}`)

/** What removing a flavor or brand does to the stock it still has. */
export function LeftStock({ left }: { left: Left }) {
  if (!left.qty) return null
  return (
    <>
      <p className="border-l-3 border-destructive pl-3">
        <strong>{left.qty} still in stock, worth {peso(left.cost)} puhunan.</strong> {left.qty === 1 ? 'It leaves' : 'They leave'} your stock too. Your cash and tubo stay the same.
      </p>
      {left.buyers.length > 0 && <p>The reservation for {left.buyers.join(', ')} will be cancelled.</p>}
      <p className="text-muted-foreground">You can undo this in History. If this stock was entered by mistake, undo its restock there instead, so the money used goes back to your cash.</p>
    </>
  )
}
