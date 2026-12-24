import { useState } from 'react'
import { recordPersonalUse, type Product, type Snapshot } from '../lib/api'
import { nextCost, peso } from '../lib/money'
import { Box, Row, Sheet, Stepper } from '../ui'
import type { SheetProps } from './types'

export function PersonalUseSheet({
  product,
  data,
  close,
  done,
}: SheetProps & { product: Product; data: Snapshot }) {
  const [id] = useState(() => crypto.randomUUID())
  const [qty, setQty] = useState(1)
  const available = data.products.find((item) => item.id === product.id)?.on_hand ?? 0
  const cost = nextCost(
    data.batches.filter((batch) => batch.product_id === product.id),
    qty,
  )
  return (
    <Sheet
      title="Record personal use"
      step="personal"
      onClose={close}
      disabled={qty > available}
      submit="Take from stock"
      onSubmit={async () => {
        await recordPersonalUse(id, product.id, qty, cost)
        await done('Personal use recorded in History')
      }}
    >
      <Row>
        <span>
          {product.name}
          <small>{available} available</small>
        </span>
        <Stepper
          label="Quantity for personal use"
          value={qty}
          min={1}
          max={Math.max(1, available)}
          onChange={setQty}
        />
      </Row>
      <Box>
        <Row>
          <span>Puhunan taken out of stock</span>
          {peso(cost)}
        </Row>
      </Box>
      <p>
        This records an owner withdrawal of stock. Cash, utang and sales stay the same. You can undo it from
        History.
      </p>
    </Sheet>
  )
}
