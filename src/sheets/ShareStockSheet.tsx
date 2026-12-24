import { useEffect, useRef, useState } from 'react'
import { Copy, ExternalLink, Link2, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { demo, getStockShare, publishStockShare, unpublishStockShare } from '../lib/api'
import { stockShareUrl, type StockShare } from '../lib/stock-share'
import { Confirm, Field } from '../ui'

export function ShareStockSheet({ close }: { close: () => void }) {
  const [share, setShare] = useState<StockShare | null>(null)
  const [title, setTitle] = useState('Didipuffz')
  const [ready, setReady] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const linkField = useRef<HTMLInputElement>(null)
  const url = share ? stockShareUrl(share.code) : null

  useEffect(() => {
    let stale = false
    void getStockShare()
      .then(
        (saved) => {
          if (stale) return
          setShare(saved)
          if (saved) setTitle(saved.title)
          setReady(true)
        },
        (err: Error) => {
          if (!stale) setError(err.message)
        },
      )
      .finally(() => {
        if (!stale) setLoading(false)
      })
    return () => {
      stale = true
    }
  }, [retry])

  async function publish() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await publishStockShare(title.trim())
      setShare(saved)
      setTitle(saved.title)
      setNotice(share ? 'Page name updated' : 'Your stock link is ready')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function stopSharing() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await unpublishStockShare()
      setShare(null)
      setNotice('Stock link turned off')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function copyLink() {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setNotice('Link copied')
    } catch {
      linkField.current?.focus()
      linkField.current?.select()
      setNotice('Select and copy the link from the field.')
    }
  }

  return (
    <Dialog form onClose={() => !busy && close()}>
      <header className="flex items-center justify-between gap-3 border-b px-5 py-3">
        <DialogTitle>Share available stock</DialogTitle>
        <Button variant="ghost" size="sm" disabled={busy} onClick={close}>
          Close
        </Button>
      </header>
      <div className="grid min-h-0 gap-4 overflow-y-auto px-5 py-5">
        <p>Anyone with the link can view the brands, flavors and quantities available.</p>
        {demo && <small>This demo link works on this computer while the demo is running.</small>}
        {loading && <p role="status">Checking link…</p>}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {!ready && !loading && (
          <Button
            variant="outline"
            onClick={() => {
              setError('')
              setLoading(true)
              setRetry((n) => n + 1)
            }}
          >
            Try again
          </Button>
        )}
        {ready && (
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              if (!busy && title.trim()) void publish()
            }}
          >
            <Field
              label="Page name"
              value={title}
              maxLength={60}
              onChange={(event) => setTitle(event.target.value)}
            />
            {url ? (
              <>
                <div className="grid gap-2 rounded-2xl bg-muted p-3.5">
                  <label htmlFor="public-stock-url" className="text-sm font-semibold">
                    Stock link
                  </label>
                  <Input
                    ref={linkField}
                    id="public-stock-url"
                    readOnly
                    value={url}
                    onFocus={(event) => event.target.select()}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" disabled={busy} onClick={() => void copyLink()}>
                      <Copy /> Copy link
                    </Button>
                    <Button asChild variant="outline">
                      <a href={url} target="_blank" rel="noreferrer">
                        <ExternalLink /> Preview
                      </a>
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={busy || !title.trim() || title.trim() === share?.title}
                  >
                    Save page name
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-destructive"
                    disabled={busy}
                    onClick={() => setAsking(true)}
                  >
                    Turn off link
                  </Button>
                </div>
              </>
            ) : (
              <Button type="submit" disabled={busy || !title.trim()}>
                {busy ? <LoaderCircle className="animate-spin" /> : <Link2 />}Publish stock link
              </Button>
            )}
          </form>
        )}
        {notice && <small role="status">{notice}</small>}
      </div>
      <Confirm
        open={asking}
        title="Turn off this stock link?"
        text="Anyone opening this link will see an unavailable page. Publishing again creates a new link."
        action="Turn off link"
        onClose={() => setAsking(false)}
        onYes={() => void stopSharing()}
      />
    </Dialog>
  )
}
