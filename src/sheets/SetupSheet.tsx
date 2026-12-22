import { useState } from 'react'
import { setupShop } from '../lib/api'
import { parseAmount } from '../lib/money'
import { Field, MoneyField, Sheet } from '../ui'
import type { SheetProps } from './types'

export function SetupSheet({ step, close, done }: SheetProps & { step: 'cash' | 'debt' | 'finish' }) {
  const [id] = useState(() => crypto.randomUUID())
  const [name, setName] = useState('')
  const [value, setValue] = useState('0')
  const [cost, setCost] = useState('0')
  const debt = step === 'debt'
  const amount = parseAmount(value),
    capital = parseAmount(cost)
  const title = { cash: 'Starting cash', debt: 'Existing utang', finish: 'Finish setup' }[step]
  return (
    <Sheet
      title={title}
      onClose={close}
      dirty={!!name || cost !== '0' || value !== '0'}
      disabled={
        amount === null || capital === null || (debt && (!name.trim() || !amount || capital > amount))
      }
      submit={step === 'finish' ? title : 'Save balance'}
      onSubmit={async () => {
        await setupShop(step, id, amount!, capital!, name)
        await done(step === 'finish' ? 'Setup complete' : 'Balance recorded')
      }}
    >
      {step === 'finish' ? (
        <p>
          Check that your cash, existing stock and unpaid balances are complete. This closes setup. Use
          Restock for new purchases.
        </p>
      ) : (
        <>
          {debt && <Field label="Buyer" value={name} onChange={(e) => setName(e.target.value)} />}
          <MoneyField
            label={debt ? 'Amount still owed' : 'Cash from tubo'}
            value={value}
            onChange={setValue}
          />
          <MoneyField
            label={debt ? 'Puhunan still to recover' : 'Cash for puhunan'}
            value={cost}
            onChange={setCost}
            hint={
              debt
                ? 'Enter 0 if the cost was already covered. This cannot exceed the outstanding balance.'
                : 'Count only money on hand. Exclude inventory and utang.'
            }
          />
        </>
      )}
    </Sheet>
  )
}
