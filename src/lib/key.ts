/** Checks the Supabase settings at build time. */
export function keyProblem(url = '', key = '', allowLoopback = false): { text: string; secret?: boolean } | null {
  let role = ''
  try {
    role = JSON.parse(atob((key.split('.')[1] ?? '').replaceAll('-', '+').replaceAll('_', '/'))).role
  } catch {
    // New-style keys are not JWTs and carry no role; their prefix is checked instead.
  }
  if (key.startsWith('sb_secret_') || role === 'service_role') {
    return { secret: true, text: 'VITE_SUPABASE_KEY is a secret key. Use the publishable or anon key, and replace the secret one in Supabase if it was ever shared.' }
  }
  if (!url || !key) return { text: 'VITE_SUPABASE_URL and VITE_SUPABASE_KEY are not both set.' }
  if (allowLoopback && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url)) return null
  if (!/^https:\/\/[^/]+$/.test(url)) return { text: 'VITE_SUPABASE_URL should look like https://your-project.supabase.co, with nothing after it.' }
  return null
}
