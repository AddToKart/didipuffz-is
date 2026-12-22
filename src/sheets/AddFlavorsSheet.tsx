import { useState } from 'react'
import { saveBrand, type Brand } from '../lib/api'
import { Sheet } from '../ui'
import { FlavorsField, parseFlavors } from './FlavorsField'
import type { SheetProps } from './types'

export function AddFlavorsSheet({ brand, close, done }: SheetProps & { brand: Brand }) {
  const [text, setText] = useState('')
  const list = parseFlavors(text)
  return (
    <Sheet title={`New flavors for ${brand.name}`} submit="Add flavors" onClose={close} disabled={list.length === 0}
      onSubmit={async () => { await saveBrand(brand.id, brand.name, brand.suggested_price, list); await done(`Added flavors to ${brand.name}`) }}>
      <FlavorsField label="Flavors" value={text} onChange={setText} />
    </Sheet>
  )
}
