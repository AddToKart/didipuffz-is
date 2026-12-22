import { useEffect, useState, type FormEvent } from 'react'
import { LoaderCircle } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { ToggleGroup } from '@/components/ui/toggle-group'
import { authSettings, cleanUsername, logIn, MIN_PASSWORD, passwordProblem, register, usernameProblem } from '../lib/auth'
import { Reveal } from '../motion'
import { Field, PasswordField } from '../ui'

const modes = { login: 'Log in', register: 'Create account' }

export function Login() {
  const [mode, setMode] = useState<keyof typeof modes>('login')
  const [open, setOpen] = useState(false) // whether new accounts are allowed
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const joining = mode === 'register'

  useEffect(() => {
    // If the settings cannot be read, offer it anyway: the server refuses when it is closed.
    void authSettings().then((s) => setOpen(s?.open ?? true))
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const name = cleanUsername(username)
    const problem = !name || !password
      ? 'Enter your username and password.'
      : !joining
        ? ''
        : usernameProblem(name) || passwordProblem(password, name) || (password !== again ? 'The two passwords do not match.' : '')
    setError(problem)
    if (problem) return
    setBusy(true)
    try {
      await (joining ? register(name, password) : logIn(name, password))
      // App shows the shop as soon as the session arrives.
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <main className="grid min-h-dvh content-center justify-items-center gap-7 bg-mango p-5">
      <motion.p className="font-display text-[clamp(2.4rem,11vw,4.5rem)] leading-none font-bold tracking-[-0.05em]"
        initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', duration: 0.6, bounce: 0.2 }}>
        Didipuffz
      </motion.p>
      <motion.form onSubmit={submit} noValidate className="grid w-full max-w-[420px] gap-4 rounded-3xl bg-card p-6 xs:p-8"
        initial={{ opacity: 0, y: 32, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', duration: 0.6, bounce: 0.2, delay: 0.06 }}>
        <h1 className={open ? 'sr-only' : 'text-[1.3rem]'}>{modes[mode]}</h1>
        {open && (
          <ToggleGroup label="Log in or create an account" options={modes} value={mode}
            onChange={(m) => { setMode(m); setError(''); setAgain('') }}
            className="flex w-full [&_button]:min-h-11 [&_button]:text-base" pill="bg-primary" chosen="text-white" />
        )}
        <Field label="Username" name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={40}
          value={username} onChange={(e) => setUsername(e.target.value)} hint={joining ? 'Letters, numbers and underscores.' : undefined} />
        <PasswordField label="Password" name="password" autoComplete={joining ? 'new-password' : 'current-password'}
          value={password} onChange={setPassword}
          hint={joining ? `At least ${MIN_PASSWORD} characters. It cannot be reset by email, so save it somewhere safe.` : undefined} />
        <Reveal show={joining}>
          <PasswordField label="Password again" name="password-again" autoComplete="new-password" value={again} onChange={setAgain} />
        </Reveal>
        <AnimatePresence>
          {error && (
            <motion.p key={error} role="alert" className="text-destructive" initial={{ opacity: 0 }} animate={{ opacity: 1, x: [0, -6, 6, -4, 4, 0] }} transition={{ duration: 0.35 }}>
              {error}
            </motion.p>
          )}
        </AnimatePresence>
        <Button size="lg" disabled={busy}>
          {busy && <LoaderCircle className="animate-spin" />}
          {joining ? (busy ? 'Creating account…' : 'Create account') : busy ? 'Logging in…' : 'Log in'}
        </Button>
      </motion.form>
    </main>
  )
}
