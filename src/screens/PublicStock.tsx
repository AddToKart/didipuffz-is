import { useCallback, useEffect, useRef, useState } from 'react'
import { Package, RefreshCw, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { loadSharedStock, stockCode, type SharedStock } from '../lib/stock-share'

type StockPage =
  | { status: 'loading' }
  | { status: 'closed' }
  | { status: 'error' }
  | { status: 'open'; stock: SharedStock }

export default function PublicStock() {
  const code = stockCode(location.pathname)
  const [page, setPage] = useState<StockPage>(code ? { status: 'loading' } : { status: 'closed' })
  const [refreshing, setRefreshing] = useState(false)
  const [search, setSearch] = useState('')
  const [brand, setBrand] = useState('')
  const current = useRef<AbortController>(null)

  const refresh = useCallback(async () => {
    if (!code) return
    current.current?.abort()
    const request = new AbortController()
    current.current = request
    setRefreshing(true)
    try {
      const stock = await loadSharedStock(code, request.signal)
      if (!request.signal.aborted) setPage(stock ? { status: 'open', stock } : { status: 'closed' })
    } catch {
      if (!request.signal.aborted) setPage({ status: 'error' })
    } finally {
      if (!request.signal.aborted) setRefreshing(false)
    }
  }, [code])

  useEffect(() => {
    if (!code) return
    void refresh()
    const refreshVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    const timer = window.setInterval(refreshVisible, 30_000)
    document.addEventListener('visibilitychange', refreshVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshVisible)
      current.current?.abort()
    }
  }, [code, refresh])

  const stock = page.status === 'open' ? page.stock : null
  const pageTitle = stock?.title
  useEffect(() => {
    document.title = pageTitle ? `Available stock | ${pageTitle}` : 'Available stock'
  }, [pageTitle])

  const brands = stock?.brands ?? []
  const picked = brands.some((group) => group.name === brand) ? brand : ''
  const term = search.trim().toLowerCase()
  const shown = brands
    .filter((group) => !picked || group.name === picked)
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => `${group.name} ${item.name}`.toLowerCase().includes(term)),
    }))
    .filter((group) => group.items.length)
  const flavors = brands.reduce((count, group) => count + group.items.length, 0)

  return (
    <main className="min-h-dvh bg-background pb-14">
      <header className="border-b-6 border-mango bg-berry text-white [--ring:var(--mango)]">
        <div className="mx-auto max-w-6xl px-5 pt-6 pb-8 sm:px-8 sm:pt-9 sm:pb-12">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex min-w-0 items-center gap-2.5 break-words font-semibold text-[#e9d8f4]">
              <Package className="size-5 flex-none text-mango" aria-hidden="true" />
              <span className="min-w-0 wrap-anywhere">{stock?.title ?? 'Stock catalog'}</span>
            </p>
            {code && (
              <Button variant="glass" size="sm" disabled={refreshing} onClick={() => void refresh()}>
                <RefreshCw className={refreshing ? 'motion-safe:animate-spin' : undefined} />
                Refresh
              </Button>
            )}
          </div>
          <h1 className="mt-6 font-display text-[clamp(1.65rem,7vw,4rem)] leading-[1.15] font-bold tracking-[-0.055em]">
            Available stock
          </h1>
          {stock && (
            <p className="mt-2 text-base text-[#e9d8f4] sm:text-lg">
              {flavors} {flavors === 1 ? 'flavor' : 'flavors'} in stock across {brands.length}{' '}
              {brands.length === 1 ? 'brand' : 'brands'}
            </p>
          )}
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-6 px-5 pt-6 sm:gap-8 sm:px-8 sm:pt-8">
        {page.status === 'loading' && <p role="status">Checking availability…</p>}
        {page.status === 'closed' && (
          <div className="rounded-2xl border bg-card p-6">
            <h2>This stock link is unavailable</h2>
            <p className="mt-1 text-muted-foreground">Ask the shop for its current link.</p>
          </div>
        )}
        {page.status === 'error' && (
          <div role="alert" className="rounded-2xl border bg-card p-6">
            <h2>Couldn’t check stock</h2>
            <p className="mt-1 text-muted-foreground">Check your connection and tap Refresh to try again.</p>
          </div>
        )}
        {stock && !flavors && (
          <div className="rounded-2xl border bg-card p-6">
            <h2>No stock is available right now</h2>
            <p className="mt-1 text-muted-foreground">Check back for updated availability.</p>
          </div>
        )}
        {stock && flavors > 0 && (
          <>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_240px]">
              <label className="relative">
                <span className="sr-only">Search brands or flavors</span>
                <Search
                  className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  className="pl-11"
                  placeholder="Search brands or flavors"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              {brands.length > 1 && (
                <NativeSelect aria-label="Brand" value={picked} onChange={(e) => setBrand(e.target.value)}>
                  <option value="">All brands</option>
                  {brands.map((group) => (
                    <option key={group.name} value={group.name}>
                      {group.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </div>
            {!shown.length && (
              <p role="status" className="rounded-2xl border bg-card p-6">
                No available flavors match your search.
              </p>
            )}
            {shown.map((group, index) => (
              <section
                key={group.name}
                aria-labelledby={`stock-brand-${index}`}
                className="rounded-2xl border bg-card"
              >
                <header className="flex flex-wrap items-baseline justify-between gap-2 rounded-t-2xl bg-secondary px-4 py-3.5 sm:px-6">
                  <h2
                    id={`stock-brand-${index}`}
                    className="min-w-0 wrap-anywhere text-xl font-bold text-primary"
                  >
                    {group.name}
                  </h2>
                  <span className="text-sm font-medium text-muted-foreground">
                    {group.items.length} {group.items.length === 1 ? 'flavor' : 'flavors'}
                  </span>
                </header>
                <ul className="grid grid-cols-[minmax(0,1fr)] gap-px overflow-hidden rounded-b-2xl bg-border pt-px sm:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
                  {group.items.map((item) => (
                    <li
                      key={item.name}
                      className="flex min-h-16 min-w-0 items-center justify-between gap-3 bg-card px-4 py-3 sm:px-6"
                    >
                      <span className="min-w-0 wrap-anywhere font-semibold">{item.name}</span>
                      <span className="shrink-0 rounded-lg bg-[#d6f1e6] px-2.5 py-1 text-sm font-bold text-[#0a6143] tabular-nums">
                        {item.available} left
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>
    </main>
  )
}
