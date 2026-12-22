import { useState } from 'react'
import { checkout, reserve, type Hold, type Product, type Snapshot } from '../lib/api'
import { nextCost, parseAmount, peso, round, split } from '../lib/money'
import { AnimatePresence, motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { ToggleGroup } from '@/components/ui/toggle-group'
import { Reveal } from '../motion'
import { Box, Field, MoneyField, Row, Sheet, SplitBar, Stepper } from '../ui'
import type { SheetProps } from './types'

const modes = { Full: 'Full', Partial: 'Partial', Unpaid: 'Unpaid' }
const item = (p: Product, qty = 1) => ({ p, qty, price: String(p.price) })

export function SellSheet({
  data,
  product,
  hold,
  reserving,
  close,
  done,
}: SheetProps & {
  data: Snapshot
  product: Product
  hold?: Hold
  reserving?: boolean
}) {
  const [id] = useState(() => crypto.randomUUID())
  const [cart, setCart] = useState(() => [item(product, hold?.qty)])
  const [buyer, setBuyer] = useState(hold?.buyer ?? '')
  const [discount, setDiscount] = useState('0')
  const [mode, setMode] = useState<keyof typeof modes>('Full')
  const [text, setText] = useState('')
  const label = (p: Product) => data.brands.find((b) => b.id === p.brand_id)?.name + ' ' + p.name
  const available = data.products.filter((p) => p.on_hand && !cart.some((c) => c.p.id === p.id))
  const subtotal = round(cart.reduce((s, c) => s + c.qty * (parseAmount(c.price) ?? 0), 0))
  const off = parseAmount(discount)
  const total = round(subtotal - (off ?? 0))
  const paid = mode === 'Full' ? total : mode === 'Unpaid' ? 0 : parseAmount(text)
  const cost = round(
    cart.reduce(
      (s, c) =>
        s +
        nextCost(
          data.batches.filter((b) => b.product_id === c.p.id),
          c.qty,
        ),
      0,
    ),
  )
  const valid =
    off !== null &&
    total >= 0 &&
    cart.every((c) => parseAmount(c.price) !== null) &&
    paid !== null &&
    paid <= total &&
    (mode !== 'Partial' || (paid > 0 && paid < total))
  const needsName = (reserving || (paid ?? 0) < total) && !buyer.trim()
  const [first] = cart
  return (
    <Sheet
      title={reserving ? 'Reserve stock' : hold ? 'Sell reservation' : 'Record sale'}
      onClose={close}
      dirty={
        !!buyer ||
        cart.length > 1 ||
        first!.qty > 1 ||
        discount !== '0' ||
        first!.price !== String(product.price) ||
        !!text
      }
      disabled={!!needsName || (!reserving && !valid)}
      submit={reserving ? 'Reserve' : valid ? 'Record sale · ' + peso(total) : 'Record sale'}
      note={
        !reserving &&
        valid && (
          <p>
            Receive {peso(paid)} now · {peso(total - paid)} utang
            {needsName && <span className="block text-owed">Enter the buyer's name to save this utang.</span>}
          </p>
        )
      }
      onSubmit={async () => {
        if (reserving) {
          await reserve(id, product.id, first!.qty, buyer)
          await done('Stock reserved')
          return
        }
        // Allocate the receipt discount by cumulative value so the last line absorbs rounding.
        let running = 0,
          allocated = 0
        const items = cart.map(({ p, qty, price }) => {
          running = round(running + qty * parseAmount(price)!)
          const target = subtotal ? round((off! * running) / subtotal) : 0
          const share = round(target - allocated)
          allocated = target
          return { product_id: p.id, qty, price: parseAmount(price)!, discount: share }
        })
        await checkout(id, items, paid!, buyer, hold?.id)
        await done('Sale saved · received ' + peso(paid!))
      }}
    >
      <AnimatePresence initial={false} mode="popLayout">
      {cart.map((c, i) => {
        const { p, qty, price } = c
        const change = (patch: Partial<typeof c>) =>
          setCart(cart.map((x) => (x === c ? { ...c, ...patch } : x)))
        return (
          <motion.div key={p.id} layout="position" initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.94 }} transition={{ type: 'spring', duration: 0.35, bounce: 0.15 }}>
          <Box>
            <Row>
              <span>{label(p)}</span>
              {i === 0 && hold ? (
                <strong>× {qty}</strong>
              ) : (
                <Stepper
                  label={p.name}
                  min={1}
                  max={p.on_hand}
                  value={qty}
                  onChange={(qty) => change({ qty })}
                />
              )}
            </Row>
            {!reserving && (
              <>
                <MoneyField label="Price each" value={price} onChange={(price) => change({ price })} />
                <div className="flex flex-wrap gap-2">
                  {[50, 20].map((n) => (
                    <Button
                      key={n}
                      type="button" variant="outline" size="chip"
                      onClick={() =>
                        change({ price: String(Math.max(0, round((parseAmount(price) ?? p.price) - n))) })
                      }
                    >
                      −₱{n} each
                    </Button>
                  ))}
                  <Button type="button" variant="outline" size="chip" onClick={() => change({ price: String(p.price) })}>
                    Usual {peso(p.price)}
                  </Button>
                  {i > 0 && (
                    <Button type="button" variant="outline" size="chip" onClick={() => setCart(cart.filter((x) => x !== c))}>
                      Remove
                    </Button>
                  )}
                </div>
                <small>Line total {peso(qty * (parseAmount(price) ?? 0))}</small>
              </>
            )}
          </Box>
          </motion.div>
        )
      })}
      </AnimatePresence>
      {reserving ? (
        <p>Held items stay in inventory. No cash or sale is recorded until checkout.</p>
      ) : (
        <>
          {available.length > 0 && (
            <NativeSelect
              aria-label="Add product"
              value=""
              onChange={(e) => setCart([...cart, item(available.find((p) => p.id === e.target.value)!)])}
            >
              <option value="" disabled>
                + Add another product
              </option>
              {available.map((p) => (
                <option key={p.id} value={p.id}>
                  {label(p)} ({p.on_hand})
                </option>
              ))}
            </NativeSelect>
          )}
          <MoneyField
            label="Extra discount on entire sale"
            value={discount}
            onChange={setDiscount}
            hint={'Subtotal ' + peso(subtotal)}
          />
          {total < 0 && <p className="text-destructive">Discount exceeds subtotal.</p>}
          <div className="grid gap-1.5">
            <span className="text-[0.95rem] font-[650]">Payment</span>
            <ToggleGroup label="Payment" options={modes} value={mode} onChange={setMode} className="flex w-full [&_button]:min-h-11 [&_button]:text-base" pill="bg-primary" chosen="text-white" />
          </div>
          <Reveal show={mode === 'Partial'}>
            <MoneyField label="Paid now" value={text} onChange={setText} hint={'More than zero and less than ' + peso(total)} />
          </Reveal>
          {valid && (
            <>
              <p>
                Puhunan {peso(cost)} · {total < cost ? 'Loss' : 'Expected tubo'}{' '}
                {peso(Math.abs(total - cost))}
              </p>
              <SplitBar {...split(total, cost, paid)} />
            </>
          )}
        </>
      )}
      <Field
        label="Buyer"
        list="buyers"
        value={buyer}
        onChange={(e) => setBuyer(e.target.value)}
        hint={needsName ? 'Enter a buyer to continue.' : undefined}
      />
      <datalist id="buyers">
        {data.buyers.map((b) => (
          <option key={b} value={b} />
        ))}
      </datalist>
    </Sheet>
  )
}
