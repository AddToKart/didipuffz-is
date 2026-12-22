import { useState } from 'react'
import { changePassword, MIN_PASSWORD, passwordProblem } from '../lib/auth'
import { PasswordField, Sheet } from '../ui'
import type { SheetProps } from './types'

export function PasswordSheet({ username, close, done }: SheetProps & { username: string }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  return (
    <Sheet title="Change password" submit="Change password" onClose={close} disabled={!current || !next || !again}
      onSubmit={async () => {
        const problem = passwordProblem(next, username) || (next !== again ? 'The two new passwords do not match.' : '')
        if (problem) throw new Error(problem)
        await changePassword(username, current, next)
        await done('Password changed')
      }}>
      {/* Lets password managers know which account this is. */}
      <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
      <PasswordField label="Current password" autoComplete="current-password" value={current} onChange={setCurrent} />
      <PasswordField label="New password" autoComplete="new-password" value={next} onChange={setNext} hint={`At least ${MIN_PASSWORD} characters.`} />
      <PasswordField label="New password again" autoComplete="new-password" value={again} onChange={setAgain} />
      <p className="text-muted-foreground">Your other devices will be logged out within an hour.</p>
    </Sheet>
  )
}
