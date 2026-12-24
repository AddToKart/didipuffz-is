export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
export const supabaseKey = import.meta.env.VITE_SUPABASE_KEY as string | undefined
export const demo = import.meta.env.DEV && import.meta.env.MODE === 'demo'

export async function demoRequest<T>(
  action: string,
  args: Record<string, unknown> = {},
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch('/__demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, args }),
    signal,
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.message)
  return result
}
