import { useState } from 'react'
import { Link2, PackagePlus, Plus } from 'lucide-react'
import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import type { Open } from '../App'
import { release, type Snapshot } from '../lib/api'
import { peso } from '../lib/money'
import { Count } from '../motion'
import { Box, Confirm, Empty, Tag } from '../ui'

export function Stock({
  data,
  open,
  done,
}: {
  done: (m: string) => Promise<void>
  data: Snapshot
  open: (o: Open) => void
}) {
  const [error, setError] = useState('')
  const [releasing, setReleasing] = useState('')
  const [search, setSearch] = useState('')
  const [hideEmpty, setHideEmpty] = useState(false)
  const [picked, setPicked] = useState('all')
  const active = data.brands.some((b) => b.id === picked) ? picked : 'all'
  const term = search.trim().toLowerCase()

  const groups = data.brands
    .filter((b) => active === 'all' || b.id === active)
    .map((brand) => {
      const own = data.products.filter((p) => p.brand_id === brand.id)
      const shown = own.filter(
        (p) => (!hideEmpty || p.on_hand > 0) && `${brand.name} ${p.name}`.toLowerCase().includes(term),
      )
      return { brand, own, shown, left: own.reduce((n, p) => n + p.on_hand, 0),
        stockCost: own.reduce((total, p) => total + p.stock_value, 0) }
    })
    .filter((g) => g.shown.length > 0 || (!term && !hideEmpty))

  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="mr-auto max-xs:basis-full">Stock</h1>
        <Button variant="outline" className="max-xs:basis-full" onClick={() => open({ sheet: 'share_stock' })}>
          <Link2 /> Share stock
        </Button>
        <Button variant="outline" className="max-xs:flex-1" onClick={() => open({ sheet: 'brand' })}>
          <Plus />
          Add brand
        </Button>
        <Button className="max-xs:flex-1" onClick={() => open({ sheet: 'restock' })}>
          <PackagePlus />
          Restock
        </Button>
      </div>
      {data.brands.length > 0 && (
        <div className="grid grid-cols-[1fr_auto] gap-3 md:grid-cols-[minmax(200px,420px)_minmax(150px,220px)_auto] md:justify-start">
          <Input
            type="search"
            className="max-md:col-span-full"
            placeholder="Search flavor or brand"
            aria-label="Search flavor or brand"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <NativeSelect aria-label="Brand" value={active} onChange={(e) => setPicked(e.target.value)}>
            <option value="all">All brands</option>
            {data.brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </NativeSelect>
          <label className="flex min-h-11 items-center gap-2.5">
            <Checkbox checked={hideEmpty} onCheckedChange={(v) => setHideEmpty(v === true)} /> In stock only
          </label>
        </div>
      )}
      {data.brands.length === 0 && (
        <Empty>No brands yet. Add one with its flavors to start tracking stock.</Empty>
      )}
      {data.brands.length > 0 && groups.length === 0 && (
        <Empty>Nothing matches. Clear the search or show all stock.</Empty>
      )}
      {error && <p role="alert">{error}</p>}
      {data.holds.length > 0 && (
        <Card>
          <CardTitle>Reserved</CardTitle>
          {data.holds.map((h) => {
            const p = data.products.find((p) => p.id === h.product_id)
            return (
              p && (
                <Box key={h.id}>
                  <strong>
                    {h.buyer}: {data.brands.find((b) => b.id === p.brand_id)?.name} {p.name} × {h.qty}
                  </strong>
                  <div className="flex flex-wrap gap-2.5">
                    <Button onClick={() => open({ sheet: 'sell', product: p, hold: h })}>Sell reservation</Button>
                    <Button variant="outline" onClick={() => setReleasing(h.id)}>Release</Button>
                  </div>
                </Box>
              )
            )
          })}
        </Card>
      )}
      <Confirm open={!!releasing} title="Release this reservation?" text="The held items go back to your stock for anyone to buy." action="Release"
        onClose={() => setReleasing('')}
        onYes={async () => {
          try {
            await release(releasing)
            setError('')
            await done('Reservation released')
          } catch (e) {
            setError((e as Error).message)
          }
        }} />
      <div className="grid items-start gap-5 md:grid-cols-[repeat(auto-fill,minmax(340px,1fr))]">
        {groups.map(({ brand, own, shown, left, stockCost }) => (
          <motion.section layout="position" key={brand.id} className="overflow-hidden rounded-2xl bg-card" transition={{ type: 'spring', duration: 0.45, bounce: 0.1 }}>
            <header className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-4.5 pt-4 pb-3">
              <h2 className="flex min-w-0 flex-1 items-center gap-3 wrap-anywhere">
                <Tag name={brand.name} tone={data.brands.indexOf(brand)} />
                {brand.name}
              </h2>
              <p className="order-1 basis-full text-[0.92rem] text-muted-foreground">
                {left} available, {own.length} {own.length === 1 ? 'flavor' : 'flavors'}, usually{' '}
                {peso(brand.suggested_price)}
                <small>{peso(stockCost)} puhunan still in stock</small>
              </p>
              <Button
                variant="ghost" size="sm"
                onClick={() => open({ sheet: 'restock', brandId: brand.id })}
                aria-label={`Restock ${brand.name}`}
              >
                Restock
              </Button>
              <Button
                variant="ghost" size="sm"
                onClick={() => open({ sheet: 'brand', brand })}
                aria-label={`Edit ${brand.name}`}
              >
                Edit
              </Button>
            </header>
            {own.length === 0 && <div className="px-4.5"><Empty>No flavors yet. Press Edit to add them.</Empty></div>}
            <ul>
              <AnimatePresence initial={false}>
              {shown.map((p) => (
                <motion.li key={p.id} className="flex min-h-15 items-center gap-2 border-t py-1.5 pr-3.5 pl-4.5 max-xs:flex-wrap"
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }}>
                  <button
                    className={cn('min-w-20 flex-1 cursor-pointer rounded-md py-0.5 text-left wrap-anywhere outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset', p.on_hand === 0 ? 'font-medium text-muted-foreground' : 'font-semibold')}
                    onClick={() => open({ sheet: 'flavor', product: p })}
                    aria-label={`Edit ${p.name}`}
                  >
                    {p.name}
                    {p.on_hand > 0 && p.on_hand <= 2 && <small className="text-owed">Low stock</small>}
                    <small>{peso(p.price)}</small>
                  </button>
                  <span className={cn('whitespace-nowrap tabular-nums', p.on_hand > 0 ? 'font-bold' : 'text-[0.92rem] font-semibold text-owed')}>
                    {p.on_hand > 0
                      ? <Count value={p.on_hand} format={String} />
                      : data.holds.some((h) => h.product_id === p.id)
                        ? 'Held'
                        : 'Sold out'}
                  </span>
                  {p.on_hand > 0 && (
                    <Button
                      variant="ghost" size="sm"
                      onClick={() => open({ sheet: 'sell', product: p, reserve: true })}
                    >
                      Reserve
                    </Button>
                  )}
                  {p.on_hand > 0 && (
                    <Button
                      variant="secondary" size="sm"
                      onClick={() => open({ sheet: 'sell', product: p })}
                      aria-label={`Sell ${brand.name} ${p.name}`}
                    >
                      Sell
                    </Button>
                  )}
                </motion.li>
              ))}
              </AnimatePresence>
            </ul>
          </motion.section>
        ))}
      </div>
    </>
  )
}
