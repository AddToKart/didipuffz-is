import { useEffect, useId, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from 'react'
import { cn } from 'cn'
import { Eye, EyeOff, LoaderCircle, Minus, Plus } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { peso } from './lib/money'
import { Count } from './motion'

/** Asks before something that cannot be taken back. */
export function Confirm({ open, title, text, action, onYes, onClose }: {
  open: boolean; title: string; text: string; action: string; onYes: () => void; onClose: () => void
}) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Go back</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onYes}>{action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** A form in a dialog. */
export function Sheet(props: {
  title: string; onClose: () => void; children: ReactNode
  dirty?: boolean; submit: string; disabled?: boolean; danger?: boolean
  /** Changing this moves the form to another step: it scrolls to the top and the new content slides in. */
  step?: string
  /** Shown right above the button, so it is seen even when the form scrolls. */
  note?: ReactNode
  /** Runs on submit. If it throws, the message is shown and the sheet stays open. */
  onSubmit: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [asking, setAsking] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const step = useRef(props.step)
  const changed = useRef(0)

  useEffect(() => {
    if (step.current === props.step) return
    step.current = props.step
    changed.current = Date.now()
    setError('')
    body.current?.scrollTo(0, 0)
    heading.current?.focus()
  }, [props.step])
  useEffect(() => {
    if (!props.dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [props.dirty])
  function close() {
    if (busy) return
    if (props.dirty) setAsking(true)
    else props.onClose()
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    // React sends events from a dialog opened by this form here too.
    if (e.target !== e.currentTarget) return
    // A double tap on "Review" must not also press the button that takes its place.
    if (busy || props.disabled || Date.now() - changed.current < 500) return
    setBusy(true)
    setError('')
    try {
      await props.onSubmit()
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(false)
  }

  return (
    <Dialog form onClose={close}>
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 pt-4 pr-3.5 pb-2.5 pl-5">
          <DialogTitle ref={heading} tabIndex={-1}>{props.title}</DialogTitle>
          <Button type="button" variant="ghost" size="sm" onClick={close} disabled={busy}>Close</Button>
        </header>
        <div ref={body} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-5 pt-1.5 pb-4.5">
          <motion.div key={props.step} className="grid grid-cols-[minmax(0,1fr)] gap-4"
            initial={step.current === props.step ? false : { opacity: 0, x: 28 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.25, ease: 'easeOut' }}>
            {props.children}
          </motion.div>
        </div>
        <footer className="grid gap-2.5 border-t px-5 pt-3 pb-[calc(0.9rem+env(safe-area-inset-bottom))] wrap-anywhere">
          {props.note}
          <AnimatePresence>
            {error && (
              <motion.p role="alert" className="text-destructive" initial={{ opacity: 0, x: 0 }} animate={{ opacity: 1, x: [0, -6, 6, -4, 4, 0] }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}>
                {error}
              </motion.p>
            )}
          </AnimatePresence>
          <Button size="lg" variant={props.danger ? 'destructive' : 'default'} className="py-2 whitespace-normal" disabled={busy || props.disabled}>
            {busy && <LoaderCircle className="animate-spin" />}
            {busy ? 'Saving…' : props.submit}
          </Button>
        </footer>
      </form>
      <Confirm open={asking} title="Discard changes?" text="What you typed here is not saved yet." action="Discard" onClose={() => setAsking(false)} onYes={props.onClose} />
    </Dialog>
  )
}

/** A label above any input. */
export function Labelled({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-[0.95rem] font-[650]">{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

export function Field({ label, hint, ...input }: { label: string; hint?: ReactNode } & ComponentProps<'input'>) {
  return <Labelled label={label} hint={hint}><Input autoComplete="off" {...input} /></Labelled>
}

export function PasswordField({ onChange, label, hint, ...input }: { label: string; hint?: ReactNode; onChange: (v: string) => void } & Omit<ComponentProps<'input'>, 'onChange' | 'type'>) {
  const [shown, setShown] = useState(false)
  const id = useId()
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[0.95rem] font-[650]">{label}</label>
      <div className="relative">
        <Input id={id} type={shown ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="pr-12"
          aria-describedby={hint ? id + 'hint' : undefined} onChange={(e) => onChange(e.target.value)} {...input} />
        <Button type="button" variant="ghost" size="icon" className="absolute top-0 right-0" aria-pressed={shown} aria-label={`Show ${label.toLowerCase()}`} onClick={() => setShown(!shown)}>
          {shown ? <EyeOff /> : <Eye />}
        </Button>
      </div>
      {hint && <small id={id + 'hint'}>{hint}</small>}
    </div>
  )
}

export function MoneyField({ value, onChange, ...rest }: { label: string; hint?: ReactNode; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return <Field {...rest} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} onFocus={(e) => e.target.select()} />
}

export function Stepper({ label, value, min = 0, max = 9999, onChange }: { label: string; value: number; min?: number; max?: number; onChange: (n: number) => void }) {
  const set = (n: number) => onChange(Math.max(min, Math.min(max, n)))
  return (
    <div className="flex gap-1" role="group" aria-label={label}>
      <Button type="button" variant="outline" size="icon" aria-label={`Less ${label}`} disabled={value <= min} onClick={() => set(value - 1)}><Minus /></Button>
      <Input inputMode="numeric" aria-label={label} className="w-13 px-0 text-center font-bold" value={value} onFocus={(e) => e.target.select()}
        onChange={(e) => set(Number(e.target.value.replace(/\D/g, '')))} />
      <Button type="button" variant="outline" size="icon" aria-label={`More ${label}`} disabled={value >= max} onClick={() => set(value + 1)}><Plus /></Button>
    </div>
  )
}

/** A gray box that groups the fields of one item. */
export const Box = ({ className, ...props }: ComponentProps<'div'>) => (
  <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-2.5 rounded-xl bg-muted p-3.5 wrap-anywhere', className)} {...props} />
)
export const Row = ({ className, ...props }: ComponentProps<'div'>) => (
  <div className={cn('flex flex-wrap items-center justify-between gap-2 font-semibold wrap-anywhere *:min-w-0', className)} {...props} />
)
export const Empty = (props: { children: ReactNode }) => <p className="py-4 text-muted-foreground" {...props} />

const tones = ['bg-[#e9dcf5] text-[#55218a]', 'bg-[#fde0e9] text-[#97224c]', 'bg-[#d6f1e6] text-[#0a6143]', 'bg-[#ffedbd] text-[#714400]']
/** The first letter of a brand, colored by its position, or of a person in a circle. */
export const Tag = ({ name, tone = 3, person }: { name: string; tone?: number; person?: boolean }) => (
  <i aria-hidden="true" className={cn('grid size-[38px] flex-none place-items-center font-bold not-italic', person ? 'rounded-full' : 'rounded-[11px]', tones[tone % 4])}>
    {name[0]?.toUpperCase()}
  </i>
)

/** Where the money goes: puhunan, tubo, and what is still owed, drawn to scale. */
export function SplitBar({ capital, profit, owed, cash }: { capital: number; profit: number; owed?: number; cash?: boolean }) {
  const parts = [
    { label: cash ? 'Cash puhunan' : 'Puhunan', value: capital, color: 'bg-chart-1' },
    { label: cash ? 'Cash tubo' : 'Tubo', value: profit, color: 'bg-chart-2' },
    ...(owed === undefined ? [] : [{ label: 'Utang', value: owed, color: 'bg-chart-3' }]),
  ]
  return (
    <div className="grid gap-2.5">
      <div className="flex h-3.5 gap-0.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
        {parts.map((p) => (
          <motion.i key={p.label} className={cn('basis-0', p.color)} initial={{ flexGrow: 0 }} animate={{ flexGrow: Math.max(p.value, 0) }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }} />
        ))}
      </div>
      <dl className="flex justify-between gap-4">
        {parts.map((p) => (
          <div key={p.label}>
            <dt className="text-[0.9rem] text-muted-foreground"><i className={cn('mr-1.5 inline-block size-[11px] rounded-[3px]', p.color)} />{p.label}</dt>
            <dd className={cn('text-[1.15rem] font-bold', p.value < 0 && 'text-destructive')}><Count value={p.value} format={peso} /></dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
