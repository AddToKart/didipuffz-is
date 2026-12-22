import { useState } from 'react'
import { collect, type Unpaid } from '../lib/api'
import { parseAmount, peso, round } from '../lib/money'
import { MoneyField, Row, Sheet, SplitBar } from '../ui'
import type { SheetProps } from './types'

export function PaymentSheet({ sales, close, done }: SheetProps & { sales: Unpaid[] }) {
  const [id] = useState(() => crypto.randomUUID())
  const buyer = sales[0]!.buyer
  const balance = round(sales.reduce((n, s) => n + s.balance, 0))
  const [text, setText] = useState(String(balance))
  const amount = parseAmount(text)
  const valid = amount !== null && amount > 0 && amount <= balance
  let left = valid ? amount : 0,
    capital = 0
  const lines = sales.map((s) => {
    const paid = Math.min(left, s.balance)
    left = round(left - paid)
    capital += Math.min(paid, Math.max(0, s.cost - s.paid))
    return (
      <Row key={s.id}>
        <span>
          {s.brand} {s.product}
          <small>Owes {peso(s.balance)}</small>
        </span>
        {peso(paid)}
      </Row>
    )
  })
  return (
    <Sheet
      title={'Payment from ' + buyer}
      onClose={close}
      dirty={text !== String(balance)}
      disabled={!valid}
      submit="Record payment"
      onSubmit={async () => {
        await collect(id, sales, amount!)
        await done(buyer + ' paid ' + peso(amount!))
      }}
    >
      <MoneyField label="Amount paid" value={text} onChange={setText} hint={'Up to ' + peso(balance)} />
      {sales.length > 1 && <p>Applied to the oldest unpaid sale first.</p>}
      {lines}
      {valid && (
        <>
          <p>Cash received and remaining utang</p>
          <SplitBar
            capital={round(capital)}
            profit={round(amount - capital)}
            owed={round(balance - amount)}
          />
        </>
      )}
    </Sheet>
  )
}
