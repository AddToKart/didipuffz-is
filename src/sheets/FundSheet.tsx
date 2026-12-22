import { useState } from 'react'
import { recordFundMove, type FundKind, type Summary } from '../lib/api'
import { parseAmount, peso } from '../lib/money'
import { NativeSelect } from '@/components/ui/native-select'
import { Field, Labelled, MoneyField, Sheet } from '../ui'
import type { SheetProps } from './types'

const kinds: Record<FundKind, string> = {
  profit_out: 'Take out tubo', capital_in: 'Add puhunan', capital_out: 'Take out puhunan', profit_in: 'Add tubo',
}

export function FundSheet({ summary, close, done }: SheetProps & { summary: Summary }) {
  const [id] = useState(() => crypto.randomUUID())
  const [kind, setKind] = useState<FundKind>(summary.profit > 0 ? 'profit_out' : 'capital_in')
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const amount = parseAmount(text)
  const out = kind.endsWith('_out')
  const fund = kind.startsWith('capital') ? { name: 'puhunan', has: summary.capital } : { name: 'tubo', has: summary.profit }
  const tooMuch = out && amount !== null && amount > fund.has
  return (
    <Sheet title="Add or take out money" onClose={close} dirty={!!text || !!note} disabled={!amount || tooMuch}
      submit={amount ? `${kinds[kind]}, ${peso(amount)}` : kinds[kind]}
      onSubmit={async () => { await recordFundMove(id, kind, amount!, note); await done(`${out ? 'Took out' : 'Added'} ${peso(amount!)} ${fund.name}`) }}>
      <Labelled label="What are you doing?">
        <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as FundKind)}>
          {Object.entries(kinds).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </NativeSelect>
      </Labelled>
      <MoneyField label="Amount" value={text} onChange={setText}
        hint={tooMuch ? `Only ${peso(fund.has)} ${fund.name} available.` : `You have ${peso(fund.has)} ${fund.name}.`} />
      <Field label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
    </Sheet>
  )
}
