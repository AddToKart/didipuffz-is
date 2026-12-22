import { authUrl, supabase } from './api'

/**
 * Supabase Auth needs an email, so a username is stored as one. The domain must never be able to receive mail:
 * whoever owned it could ask for a password reset and take over every account. `.internal` is reserved for private use.
 * Changing it locks out every existing account.
 */
const DOMAIN = '@didipuffz.internal'
export const MIN_PASSWORD = 8

export const cleanUsername = (text: string) => text.trim().toLowerCase()
export const usernameOf = (email?: string) => email?.replace(DOMAIN, '') ?? ''
export function usernameProblem(name: string) {
  return /^[a-z0-9_]{3,20}$/.test(name) ? '' : 'Use 3 to 20 letters, numbers or underscores.'
}
export function passwordProblem(password: string, username = '') {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`
  // Supabase stores bcrypt hashes, which only read the first 72 bytes.
  if (new TextEncoder().encode(password).length > 72) return 'That password is too long. Use up to 72 characters.'
  if (username && password.toLowerCase().includes(username)) return 'Do not put your username in the password.'
  return ''
}

const messages: Record<string, string> = {
  invalid_credentials: 'Wrong username or password.',
  user_already_exists: 'That username is taken. Try another one.',
  email_exists: 'That username is taken. Try another one.',
  signup_disabled: 'Registration is closed.',
  weak_password: 'That password is too easy to guess. Use a longer one.',
  same_password: 'That is already your password.',
  over_request_rate_limit: 'Too many tries. Wait a few minutes, then try again.',
}
export function authError(e: { message: string; code?: string }) {
  const known = messages[e.code ?? '']
  if (known) return new Error(known)
  console.error(e)
  if (/fetch|network|load failed/i.test(e.message)) return new Error('No connection. Check your internet and try again.')
  return new Error(`That did not work: ${e.message}`)
}

/** What the project allows. Null when it cannot be read; the server still decides either way. */
export async function authSettings() {
  try {
    const response = await fetch(authUrl('settings'))
    if (!response.ok) throw new Error(`Auth settings: ${response.status}`)
    const s = (await response.json()) as { disable_signup: boolean; mailer_autoconfirm: boolean }
    return { open: !s.disable_signup, confirmsEmail: !s.mailer_autoconfirm }
  } catch (e) {
    console.error(e)
    return null
  }
}

export async function logIn(username: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email: cleanUsername(username) + DOMAIN, password })
  if (error) throw authError(error)
}

export async function register(username: string, password: string) {
  // With email confirmation on, Supabase would create an account that waits forever for a mail that cannot arrive.
  const settings = await authSettings()
  if (settings && !settings.open) throw new Error('Registration is closed.')
  if (settings?.confirmsEmail) throw new Error('Registration is not ready: turn off "Confirm email" in Supabase first.')
  const { data, error } = await supabase.auth.signUp({ email: cleanUsername(username) + DOMAIN, password })
  if (error) throw authError(error)
  if (!data.session) throw new Error('The account was made but could not open. Turn off "Confirm email" in Supabase.')
}

/** Checks the current password first, then logs out every other device. */
export async function changePassword(username: string, current: string, next: string) {
  await logIn(username, current).catch((e: Error) => {
    throw e.message === messages.invalid_credentials ? new Error('Your current password is wrong.') : e
  })
  const { error } = await supabase.auth.updateUser({ password: next, current_password: current })
  if (error) throw authError(error)
  const others = await supabase.auth.signOut({ scope: 'others' })
  if (others.error) throw new Error('Your password was changed, but other devices may still be logged in.')
}
