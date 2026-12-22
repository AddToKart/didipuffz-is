import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { archiveBrand, saveBrand, type Brand } from '../lib/api'
import { parseAmount } from '../lib/money'
import { Field, MoneyField, Sheet } from '../ui'
import { FlavorsField, parseFlavors } from './FlavorsField'
import type { SheetProps } from './types'

export function BrandSheet({ brand, onSaved, close, done }: SheetProps & { brand?: Brand; onSaved?: (id: string) => void }) {
  const [id] = useState(() => brand?.id ?? crypto.randomUUID())
  const [name, setName] = useState(brand?.name ?? '')
  const [priceText, setPriceText] = useState(brand ? String(brand.suggested_price) : '')
  const [flavors, setFlavors] = useState('')
  const [removing, setRemoving] = useState(false)
  const price = parseAmount(priceText)
  const list = parseFlavors(flavors)

  if (removing && brand) {
    return (
      <Sheet step="remove" title={`Remove ${brand.name}?`} submit="Remove brand" danger onClose={() => setRemoving(false)}
        onSubmit={async () => { await archiveBrand(brand.id); await done(`Removed ${brand.name}`) }}>
        <p>It disappears from Stock with all its flavors. Its past sales stay in History.</p>
      </Sheet>
    )
  }
  return (
    <Sheet step="edit" title={brand ? `Edit ${brand.name}` : 'Add brand'} submit={brand ? 'Save brand' : 'Add brand'} onClose={close}
      disabled={!name.trim() || price === null}
      onSubmit={async () => { await saveBrand(id, name, price!, list); onSaved?.(id); await done(`Saved ${name.trim()}`) }}>
      <Field label="Brand name" placeholder="MAC 1500" value={name} onChange={(e) => setName(e.target.value)} />
      <MoneyField label="Usual price" placeholder="250" value={priceText} onChange={setPriceText}
        hint="Only a starting point. You can change the price on every sale." />
      <FlavorsField label={brand ? 'Add more flavors' : 'Flavors'} value={flavors} onChange={setFlavors} />
      {brand && <Button type="button" variant="link" size="inline" className="justify-self-start text-destructive" onClick={() => setRemoving(true)}>Remove brand</Button>}
    </Sheet>
  )
}
