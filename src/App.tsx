import type { Session } from '@supabase/supabase-js'
import { cn } from 'cn'
import { Boxes, History as Clock, LayoutGrid, KeyRound, LogOut, UserRound, Wallet, FlaskConical } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Toaster } from '@/components/ui/sonner'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  configured,
  demo,
  loadActivity,
  loadItems,
  loadSnapshot,
  type Activity,
  type ItemSale,
  supabase,
  type Hold,
  type Brand,
  type Product,
  type Snapshot,
  type Unpaid,
} from './lib/api'
import { usernameOf } from './lib/auth'
import { History } from './screens/History'
import { Home } from './screens/Home'
import { Login } from './screens/Login'
import { Stock } from './screens/Stock'
import { Utang } from './screens/Utang'
import { BrandSheet } from './sheets/BrandSheet'
import { FlavorSheet } from './sheets/FlavorSheet'
import { CashCountSheet } from './sheets/CashCountSheet'
import { FundSheet } from './sheets/FundSheet'
import { PaymentSheet } from './sheets/PaymentSheet'
import { PasswordSheet } from './sheets/PasswordSheet'
import { RestockSheet } from './sheets/RestockSheet'
import { SetupSheet } from './sheets/SetupSheet'
import { SellSheet } from './sheets/SellSheet'
import { ShareStockSheet } from './sheets/ShareStockSheet'

export type Open =
  | { sheet: 'sell'; product: Product; hold?: Hold; reserve?: boolean }
  | { sheet: 'setup'; step: 'cash' | 'debt' | 'finish' }
  | { sheet: 'restock'; opening?: boolean; brandId?: string }
  | { sheet: 'brand'; brand?: Brand }
  | { sheet: 'flavor'; product: Product }
  | { sheet: 'pay'; sales: Unpaid[] }
  | { sheet: 'fund' }
  | { sheet: 'cash_count' }
  | { sheet: 'share_stock' }
  | { sheet: 'password' }

/** Every transaction and every flavor sold, for the charts. */
export interface Records {
  rows: Activity[] | null
  items: ItemSale[] | null
  error: string
}

const tabs = { home: 'Home', stock: 'Stock', utang: 'Utang', history: 'History' }
const icons = { home: LayoutGrid, stock: Boxes, utang: Wallet, history: Clock }
type Tab = keyof typeof tabs
const currentTab = (): Tab => {
  const hash = location.hash.slice(1)
  return Object.hasOwn(tabs, hash) ? (hash as Tab) : 'home'
}

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    if (!configured) return
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  if (demo) return <Shop />
  if (!configured) {
    return (
      <main className="mx-auto mt-[20vh] grid max-w-lg gap-2 px-5">
        <h1>Connect Supabase</h1>
        <p>
          To try the app locally without an account, run <code>npm run demo</code>.
        </p>
        <p>
          Copy <code>.env.example</code> to <code>.env</code>, fill in the two values, then restart or build again. The
          README has the steps.
        </p>
      </main>
    )
  }
  if (session === undefined)
    return (
      <main className="mx-auto mt-[20vh] max-w-lg px-5">
        <p>Loading…</p>
      </main>
    )
  if (!session) return <Login />
  return <Shop key={session.user.id} username={usernameOf(session.user.email)} />
}

function Shop({ username = '' }: { username?: string }) {
  const [data, setData] = useState<Snapshot | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState(currentTab)
  const [open, setOpened] = useState<Open | null>(null)
  // Every opening gets its own key, so a form reopened while its exit still plays never reuses the old entry's id.
  const [openings, setOpenings] = useState(0)
  const setOpen = (o: Open | null) => {
    if (o) setOpenings((n) => n + 1)
    setOpened(o)
  }
  const [version, setVersion] = useState(0) // tells the records to reload
  const [records, setRecords] = useState<Records>({ rows: null, items: null, error: '' })
  const latest = useRef(0)

  const refresh = useCallback(async () => {
    const mine = ++latest.current
    try {
      const next = await loadSnapshot()
      if (mine !== latest.current) return true // a newer refresh is on its way
      setData(next)
      setError('')
      setVersion((v) => v + 1)
      return true
    } catch (e) {
      if (mine === latest.current) setError((e as Error).message)
      return false
    }
  }, [])

  useEffect(() => {
    void refresh()
    const onHash = () => {
      setTab(currentTab())
      scrollTo(0, 0)
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    } // he may have used the other device
    addEventListener('hashchange', onHash)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      removeEventListener('hashchange', onHash)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  useEffect(() => {
    if (!version) return
    let stale = false
    Promise.all([loadActivity(), loadItems()]).then(
      ([rows, items]) => !stale && setRecords({ rows, items, error: '' }),
      (e: Error) => !stale && setRecords((old) => ({ ...old, error: e.message })),
    )
    return () => {
      stale = true
    }
  }, [version])

  const close = () => setOpen(null)
  const done = async (message: string) => {
    setOpen(null)
    toast.success(message)
    await refresh()
  }

  return (
    <>
      <div className="md:grid md:min-h-dvh md:grid-cols-[208px_minmax(0,1fr)]">
        <header className="flex min-h-[58px] items-center justify-between bg-berry px-gutter text-white [--ring:var(--mango)] md:sticky md:top-0 md:z-30 md:h-dvh md:flex-col md:items-stretch md:justify-start md:gap-8 md:px-3.5 md:pt-7 md:pb-5">
          <a className="font-display text-[1.05rem] font-bold tracking-[-0.03em] md:pl-3 md:text-[1.2rem]" href="#home">Didipuffz</a>
          <motion.nav layoutRoot aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex bg-berry pb-[env(safe-area-inset-bottom)] md:static md:flex-col md:gap-1 md:pb-0">
            {(Object.keys(tabs) as Tab[]).map((t) => {
              const Icon = icons[t]
              const here = t === tab
              return (
                <a key={t} href={`#${t}`} aria-current={here ? 'page' : undefined}
                  className={cn('group relative flex min-h-[60px] flex-1 flex-col items-center justify-center gap-0.5 text-[0.82rem] font-semibold transition-colors duration-200 md:min-h-12 md:flex-none md:flex-row md:justify-start md:gap-3 md:rounded-xl md:px-3.5 md:text-base', here ? 'text-mango md:text-foreground' : 'text-[#d5c4e2] hover:text-white')}>
                  {here && <motion.span layoutId="here" className="absolute inset-x-2 inset-y-1.5 rounded-xl bg-white/10 md:inset-0 md:bg-mango" transition={{ type: 'spring', duration: 0.45, bounce: 0.2 }} />}
                  <Icon size={19} className="relative transition-transform duration-200 group-hover:scale-110" />
                  <span className="relative">{tabs[t]}</span>
                  {t === 'utang' && !!data?.unpaid.length && (
                    <b className={cn('absolute top-1.5 left-[calc(50%+8px)] min-w-5 rounded-full bg-mango px-1.5 text-center text-[0.74rem] text-foreground md:relative md:top-auto md:left-auto md:ml-auto md:min-w-6', here && 'md:bg-foreground md:text-white')}>
                      {new Set(data.unpaid.map((s) => s.buyer)).size}
                    </b>
                  )}
                </a>
              )
            })}
          </motion.nav>
          {demo ? (
            <details className="relative text-[0.9rem] md:mt-auto md:pl-3.5">
              <summary className="flex min-h-10 items-center gap-1.5 font-semibold text-[#d5c4e2]"><FlaskConical size={15} /> Local demo</summary>
              <p className="absolute right-0 z-40 w-[230px] rounded-xl bg-card p-3 text-foreground md:right-auto md:bottom-11 md:left-1.5">Test data clears when you stop the demo server.</p>
            </details>
          ) : (
            <details className="relative text-[0.9rem] md:mt-auto md:pl-3.5"
              onClick={(e) => { if ((e.target as HTMLElement).closest('button')) e.currentTarget.open = false }}
              onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false }}>
              <summary className="flex min-h-10 items-center gap-1.5 font-semibold text-[#d5c4e2] hover:text-white" aria-label={`Account: ${username}`}>
                <UserRound size={17} className="flex-none" /> <span className="max-w-32 truncate">{username}</span>
              </summary>
              <div className="absolute right-0 z-40 grid w-52 rounded-xl bg-card p-1.5 text-foreground shadow-lg md:right-auto md:bottom-11 md:left-0 md:w-[180px] md:p-1">
                <Button variant="ghost" size="sm" className="justify-start" onClick={() => setOpen({ sheet: 'password' })}><KeyRound /> Change password</Button>
                <Button variant="ghost" size="sm" className="justify-start" onClick={() => void supabase.auth.signOut({ scope: 'local' })}><LogOut /> Log out</Button>
              </div>
            </details>
          )}
        </header>
        <motion.main key={tab} className="grid grid-cols-[minmax(0,1fr)] content-start gap-5 overflow-x-clip px-gutter pt-5 pb-26 md:gap-6 md:pt-7 md:pb-10"
          initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: 'easeOut' }}>
          {error && (
            <div className="flex items-center justify-between gap-4 rounded-xl border-l-4 border-destructive bg-card px-4 py-3" role="alert">
              <span>{data ? 'These numbers may be old. ' : ''}{error}</span>
              <Button variant="outline" onClick={() => void refresh()}>Reload</Button>
            </div>
          )}
          {!data ? (
            !error && <Loading />
          ) : tab === 'home' ? (
            <Home data={data} records={records} open={setOpen} />
          ) : tab === 'stock' ? (
            <Stock done={done} data={data} open={setOpen} />
          ) : tab === 'utang' ? (
            <Utang data={data} open={setOpen} />
          ) : (
            <History records={records} done={done} />
          )}
        </motion.main>
      </div>
      <AnimatePresence>
      {data && open?.sheet === 'sell' && (
        <SellSheet key={openings}
          hold={open.hold}
          reserving={open.reserve}
          data={data}
          product={open.product}
          close={close}
          done={done}
        />
      )}
      {data && open?.sheet === 'restock' && (
        <RestockSheet key={openings}
          opening={open.opening}
          data={data}
          brandId={open.brandId}
          reload={refresh}
          close={close}
          done={done}
        />
      )}
      {data && open?.sheet === 'brand' && <BrandSheet key={openings} data={data} brand={open.brand} close={close} done={done} />}
      {data && open?.sheet === 'flavor' && <FlavorSheet key={openings} data={data} product={open.product} close={close} done={done} />}
      {open?.sheet === 'pay' && <PaymentSheet key={openings} sales={open.sales} close={close} done={done} />}
      {open?.sheet === 'password' && <PasswordSheet key={openings} username={username} close={close} done={done} />}
      {open?.sheet === 'setup' && <SetupSheet key={openings} step={open.step} close={close} done={done} />}
      {data && open?.sheet === 'cash_count' && <CashCountSheet key={openings} summary={data.summary} close={close} done={done} />}
      {data && open?.sheet === 'fund' && <FundSheet key={openings} summary={data.summary} close={close} done={done} />}
      {open?.sheet === 'share_stock' && <ShareStockSheet key={openings} close={close} />}
      </AnimatePresence>
      <Toaster />
    </>
  )
}

function Loading() {
  return (
    <div role="status" className="grid gap-5">
      <span className="sr-only">Loading</span>
      <Skeleton className="-mx-gutter -mt-5 h-80 rounded-none md:-mt-7" />
      <div className="grid gap-5 lg:grid-cols-3">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-64 rounded-2xl bg-card" />)}
      </div>
    </div>
  )
}
