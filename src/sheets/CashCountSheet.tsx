import { useState } from 'react'
import { reconcileCash, type Summary } from '../lib/api'
import { parseAmount, peso, round } from '../lib/money'
import { Box, Field, MoneyField, Row, Sheet } from '../ui'
import type { SheetProps } from './types'

export function CashCountSheet({ summary, close, done }: SheetProps & { summary: Summary }) {
  const [id] = useState(() => crypto.randomUUID())
  const [expected] = useState(summary)
  const [counted, setCounted] = useState('')
  const [capital, setCapital] = useState(String(Math.max(expected.capital, 0)))
  const [note, setNote] = useState('')
  const recorded = round(expected.capital + expected.profit)
  const actual = parseAmount(counted)
  const capitalAmount = parseAmount(capital)
  const profitAmount = actual !== null && capitalAmount !== null ? round(actual - capitalAmount) : null
  const changed = summary.capital !== expected.capital || summary.profit !== expected.profit
  const valid =
    !changed &&
    profitAmount !== null &&
    profitAmount >= 0 &&
    (capitalAmount !== expected.capital || profitAmount !== expected.profit) &&
    !!note.trim()

  return (
    <Sheet
      title="Check cash balance"
      onClose={close}
      dirty={!!counted || !!note || capital !== String(Math.max(expected.capital, 0))}
      submit="Save cash count"
      disabled={!valid}
      onSubmit={async () => {
        await reconcileCash(id, expected, actual!, capitalAmount!, note)
        await done('Cash count saved in History')
      }}
    >
      <p>Count the money you actually have for the shop. Review the difference before saving.</p>
      <Box>
        <Row>
          <span>Cash recorded in the app</span>
          {peso(recorded)}
        </Row>
        {actual !== null && (
          <Row>
            <span>Difference</span>
            {actual > recorded ? '+' : ''}
            {peso(round(actual - recorded))}
          </Row>
        )}
      </Box>
      <MoneyField label="Cash counted" value={counted} onChange={setCounted} placeholder="e.g. 4600" />
      <MoneyField
        label="Puhunan share of counted cash"
        value={capital}
        onChange={setCapital}
        hint="Decide how much to set aside for restocks. The rest becomes cash tubo."
      />
      {profitAmount !== null &&
        (profitAmount < 0 ? (
          <small className="text-owed">The puhunan share exceeds the counted cash.</small>
        ) : (
          <Row>
            <span>Cash tubo after adjustment</span>
            {peso(profitAmount)}
          </Row>
        ))}
      <Field
        label="Reason"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="e.g. Recount after checking Excel"
        maxLength={250}
        hint="Check for missing payments, restocks or withdrawals first. Save a cash adjustment for any remaining difference."
      />
      {changed && (
        <p role="alert">The recorded balance changed. Reopen this form to check the latest amount.</p>
      )}
    </Sheet>
  )
}
