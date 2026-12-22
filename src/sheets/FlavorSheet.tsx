import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { archiveProduct, saveProduct, type Product } from '../lib/api'
import { parseAmount, peso } from '../lib/money'
import { Field, MoneyField, Sheet } from '../ui'
import type { SheetProps } from './types'

export function FlavorSheet({ product, close, done }: SheetProps & { product: Product }) {
  const [name, setName] = useState(product.name)
  const [priceText, setPriceText] = useState(product.own_price === null ? '' : String(product.own_price))
  const [removing, setRemoving] = useState(false)
  const price = parseAmount(priceText)
  const valid = name.trim() !== '' && (priceText.trim() === '' || price !== null)

  if (removing) {
    return (
      <Sheet step="remove" title={`Remove ${product.name}?`} submit="Remove flavor" danger onClose={() => setRemoving(false)}
        onSubmit={async () => { await archiveProduct(product.id); await done(`Removed ${product.name}`) }}>
        <p>It disappears from Stock. Its past sales stay in History.</p>
      </Sheet>
    )
  }
  return (
    <Sheet step="edit" title={`Edit ${product.name}`} submit="Save flavor" onClose={close} disabled={!valid}
      onSubmit={async () => { await saveProduct(product.id, name, price); await done(`Saved ${name.trim()}`) }}>
      <p className="text-muted-foreground">
        {product.on_hand} in stock, {product.sold} sold{product.last_cost !== null && `, last puhunan ${peso(product.last_cost)}`}
      </p>
      <Field label="Flavor name" value={name} onChange={(e) => setName(e.target.value)} />
      <MoneyField label="Usual price for this flavor" value={priceText} onChange={setPriceText}
        hint="Leave empty to use the brand's usual price." />
      <Button type="button" variant="link" size="inline" className="justify-self-start text-destructive" onClick={() => setRemoving(true)}>Remove flavor</Button>
    </Sheet>
  )
}
