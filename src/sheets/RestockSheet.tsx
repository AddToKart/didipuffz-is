import { useState } from 'react'
import { recordRestock, type Snapshot } from '../lib/api'
import { fundRestock, parseAmount, peso, round } from '../lib/money'
import { Plus } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Reveal } from '../motion'
import { Box, Labelled, MoneyField, Row, Sheet, Stepper } from '../ui'
import { AddFlavorsSheet } from './AddFlavorsSheet'
import { BrandSheet } from './BrandSheet'
import type { SheetProps } from './types'

export function RestockSheet({
  data,
  brandId,
  opening = false,
  reload,
  close,
  done,
}: SheetProps & { data: Snapshot; brandId?: string; opening?: boolean; reload: () => Promise<boolean> }) {
  const [id] = useState(() => crypto.randomUUID())
  const [picked, setPicked] = useState(brandId)
  const brand = data.brands.find((b) => b.id === picked) ?? data.brands[0]
  const [adding, setAdding] = useState<'brand' | 'flavors' | null>(null)
  const [forms, setForms] = useState(0) // a new key per opening, so an entry never reuses the last one's id
  const add = (what: 'brand' | 'flavors') => {
    setForms((n) => n + 1)
    setAdding(what)
  }
  const [qty, setQty] = useState<Record<string, number>>({})
  const [cost, setCost] = useState<Record<string, string>>({})
  const [defaults, setDefaults] = useState<Record<string, string>>({})
  const [review, setReview] = useState(false)
  const [source, setSource] = useState('')
  const [custom, setCustom] = useState('0')
  const [lastCosts] = useState(() => new Map(data.products.map((p) => [p.id, p.last_cost])))
  const rows = data.products.map((p) => ({
    p,
    n: qty[p.id] ?? 0,
    value: cost[p.id] ?? defaults[p.brand_id] ?? String(lastCosts.get(p.id) ?? ''),
  }))
  const lines = rows.filter((r) => r.n > 0)
  const missing = lines.find((r) => parseAmount(r.value) === null)
  const total = round(lines.reduce((s, r) => s + r.n * (parseAmount(r.value) ?? 0), 0))
  const count = lines.reduce((s, r) => s + r.n, 0)
  const { capital, profit } = data.summary
  const money = fundRestock(total, capital, profit, source === 'profit')
  const maxProfit = Math.min(money.short, Math.max(0, profit))
  const use = source === 'custom' ? parseAmount(custom) : money.fromProfit
  const needsChoice = !opening && money.short > 0
  const invalid =
    needsChoice && (!source || use === null || use > maxProfit || (source === 'profit' && !maxProfit))
  const personal = round(money.short - (use ?? 0))
  const added = async () => {
    if (!(await reload())) throw new Error('Saved. Check your connection and retry to refresh the list.')
    setAdding(null)
  }
  return (
    <>
      <Sheet
        step={review ? 'review' : 'items'}
        title={opening ? 'Existing stock' : review ? 'Review purchase' : 'Restock'}
        onClose={close}
        dirty={!!(count || Object.keys(cost).length || Object.keys(defaults).length)}
        disabled={!count || !!missing || (review && invalid)}
        note={
          missing ? (
            <p className="text-owed">
              Enter puhunan for {data.brands.find((b) => b.id === missing.p.brand_id)?.name} {missing.p.name}.
            </p>
          ) : count ? (
            <p>
              {count} {count === 1 ? 'item' : 'items'} · {peso(total)}
            </p>
          ) : null
        }
        submit={!review ? 'Review items' : opening ? 'Save existing stock' : 'Confirm restock'}
        onSubmit={async () => {
          if (!review) {
            setReview(true)
            setSource('')
            return
          }
          await recordRestock({
            id,
            opening,
            items: lines.map(({ p, n, value }) => ({
              product_id: p.id,
              qty: n,
              unit_cost: parseAmount(value)!,
            })),
            fromCapital: opening ? 0 : money.fromCapital,
            fromProfit: opening ? 0 : use!,
            newMoney: opening ? 0 : personal,
          })
          await done('Added ' + count + ' to stock')
        }}
      >
        {review ? (
          <>
            {data.brands.map((b) => {
              const items = lines.filter((r) => r.p.brand_id === b.id)
              return (
                items.length > 0 && (
                  <div key={b.id}>
                    <h2>{b.name}</h2>
                    {items.map(({ p, n, value }) => (
                      <Row key={p.id} className="min-h-12">
                        <span>
                          {p.name}
                          <small>
                            {n} × {peso(Number(value.replaceAll(',', '')))}
                          </small>
                        </span>
                        {peso(n * parseAmount(value)!)}
                      </Row>
                    ))}
                  </div>
                )
              )
            })}
            <Button type="button" variant="outline" onClick={() => setReview(false)}>
              Edit items or add another brand
            </Button>
            {opening ? (
              <p>Starting inventory only. Cash stays unchanged.</p>
            ) : (
              <>
                <p>
                  Use {peso(money.fromCapital)} from puhunan. Available tubo is {peso(profit)}.
                </p>
                {needsChoice && (
                  <>
                    <h2>Cover the {peso(money.short)} shortage</h2>
                    <RadioGroup value={source} onValueChange={setSource} aria-label="How to cover the shortage">
                      {['personal', ...(maxProfit > 0 ? ['profit', 'custom'] : [])].map((k) => (
                        <label className="flex min-h-11 cursor-pointer items-center gap-2.5" key={k}>
                          <RadioGroupItem value={k} />
                          {k === 'personal'
                            ? 'Pay from my pocket'
                            : k === 'profit'
                              ? 'Use tubo first, then personal money'
                              : 'Choose how much tubo to use'}
                        </label>
                      ))}
                    </RadioGroup>
                    <Reveal show={source === 'custom'}>
                      <MoneyField label="Use tubo" value={custom} onChange={setCustom} hint={'Up to ' + peso(maxProfit)} />
                    </Reveal>
                  </>
                )}
                {!invalid && (
                  <Box>
                    <p>Tubo used {peso(use!)}</p>
                    <p>Personal money {peso(personal)}</p>
                    <strong>Cash left {peso(capital + profit - money.fromCapital - use!)}</strong>
                  </Box>
                )}
              </>
            )}
          </>
        ) : (
          <>
            {opening && <p>Only include items you already own. This won’t deduct cash.</p>}
            {brand && (
              <Labelled label="Brand">
                <NativeSelect value={brand.id} onChange={(e) => setPicked(e.target.value)}>
                  {data.brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} · {lines.filter((r) => r.p.brand_id === b.id).reduce((s, r) => s + r.n, 0)}{' '}
                      selected
                    </option>
                  ))}
                </NativeSelect>
              </Labelled>
            )}
            <div className="flex flex-wrap gap-2.5">
              <Button type="button" variant="outline" onClick={() => add('brand')}>
                <Plus /> New brand
              </Button>
              {brand && (
                <Button type="button" variant="outline" onClick={() => add('flavors')}>
                  <Plus /> New flavor
                </Button>
              )}
            </div>
            <small>New brands and flavors save immediately. Quantities save after review.</small>
            {brand && (
              <>
                <MoneyField
                  label="Default puhunan each (optional)"
                  value={defaults[brand.id] ?? ''}
                  onChange={(v) => setDefaults({ ...defaults, [brand.id]: v })}
                  hint="Leave blank to use each flavor’s last cost. Individual edits take priority."
                />
                {rows
                  .filter((r) => r.p.brand_id === brand.id)
                  .map(({ p, n, value }) => (
                    <Box key={p.id} className="gap-4">
                      <Row>
                        <span>
                          {p.name}
                          <small>{p.on_hand} available</small>
                        </span>
                        <Stepper label={p.name} value={n} onChange={(v) => setQty({ ...qty, [p.id]: v })} />
                      </Row>
                      <Reveal show={n > 0}>
                        <MoneyField
                          label={p.name + ' · puhunan each'}
                          value={value}
                          onChange={(v) => setCost({ ...cost, [p.id]: v })}
                        />
                      </Reveal>
                    </Box>
                  ))}
              </>
            )}
          </>
        )}
      </Sheet>
      <AnimatePresence>
      {adding === 'brand' && <BrandSheet key={forms} data={data} onSaved={setPicked} close={() => setAdding(null)} done={added} />}
      {adding === 'flavors' && brand && (
        <AddFlavorsSheet key={forms} brand={brand} close={() => setAdding(null)} done={added} />
      )}
      </AnimatePresence>
    </>
  )
}
