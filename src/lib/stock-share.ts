import { demo, demoRequest, supabaseKey, supabaseUrl } from './backend'

export interface StockShare {
  code: string
  title: string
}

export interface SharedStock {
  title: string
  brands: { name: string; items: { name: string; available: number }[] }[]
}

const stockPath = /^\/stocks\/([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})\/?$/i
export const isPublicStockPath = (path: string) => /^\/stocks(?:\/|$)/.test(path)
export const stockCode = (path: string) => stockPath.exec(path)?.[1] ?? null
export const stockShareUrl = (code: string) => new URL(`/stocks/${code}`, location.origin).href

export async function loadSharedStock(code: string, signal: AbortSignal): Promise<SharedStock | null> {
  if (demo) return demoRequest<SharedStock | null>('get_shared_stock', { p_code: code }, signal)
  if (!supabaseUrl || !supabaseKey) throw new Error('The stock page is not connected.')
  // Use only the public API key. This request never reads an owner's session.
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/get_shared_stock`, {
    method: 'POST',
    headers: { apikey: supabaseKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_code: code }),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal,
  })
  if (!response.ok) throw new Error('Couldn’t check available stock. Try refreshing.')
  return response.status === 204 ? null : response.json()
}
