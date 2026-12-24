import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { archiveProduct, saveProduct, type Product, type Snapshot } from '../lib/api'
import { parseAmount, peso } from '../lib/money'
import { Field, MoneyField, Sheet } from '../ui'
import { PersonalUseSheet } from './PersonalUseSheet'
import { LeftStock, leftStock, removeLabel } from './LeftStock'
import type { SheetProps } from './types'

export function FlavorSheet({ product, data, close, done }: SheetProps & { product: Product; data: Snapshot }) {
  const [name, setName] = useState(product.name)
  const [priceText, setPriceText] = useState(product.own_price === null ? '' : String(product.own_price))
  const [personal, setPersonal] = useState(false)
  const [removing, setRemoving] = useState(false)
  const price = parseAmount(priceText)
  const valid = name.trim() !== '' && (priceText.trim() === '' || price !== null)

  if (personal) return <PersonalUseSheet product={product} data={data} close={() => setPersonal(false)} done={done} />

  if (removing) {
    const left = leftStock(data, [product.id])
    return (
      <Sheet step="remove" title={`Remove ${product.name}?`} submit={removeLabel('flavor', left)} danger onClose={() => setRemoving(false)}
        onSubmit={async () => { await archiveProduct(product.id, left.qty); await done(`Removed ${product.name}`) }}>
        <p>It disappears from Stock. Its past sales stay in History.</p>
        <LeftStock left={left} />
      </Sheet>
    )
  }
  return (
    <Sheet step="edit" title={`Edit ${product.name}`} submit="Save flavor" onClose={close} disabled={!valid}
      onSubmit={async () => { await saveProduct(product.id, name, price); await done(`Saved ${name.trim()}`) }}>
      <p className="text-muted-foreground">
        {product.on_hand} in stock, {product.sold} sold{product.last_cost !== null && `, last supplier cost ${peso(product.last_cost)}`}
      </p>
      <Field label="Flavor name" value={name} onChange={(e) => setName(e.target.value)} />
      <MoneyField label="Usual price for this flavor" value={priceText} onChange={setPriceText}
        hint="Leave empty to use the brand's usual price." />
      {product.on_hand > 0 && <Button type="button" variant="outline" onClick={() => setPersonal(true)}>Record personal use</Button>}
      <Button type="button" variant="link" size="inline" className="justify-self-start text-destructive" onClick={() => setRemoving(true)}>Remove flavor</Button>
    </Sheet>
  )
}
