import * as React from 'react'
import { cn } from 'cn'
import { motion, useIsPresent } from 'motion/react'
import { Dialog as DialogPrimitive } from 'radix-ui'

/**
 * Rises from the bottom on phones, grows from the center on PC.
 * Render it inside <AnimatePresence>: it is open while mounted and plays its exit when removed.
 */
function Dialog({ onClose, children, className, form }: {
  onClose: () => void
  children: React.ReactNode
  className?: string
  /** A form stays open when the page behind it is tapped. */
  form?: boolean
}) {
  const present = useIsPresent()
  const opener = React.useRef(document.activeElement)
  const [wide] = React.useState(() => matchMedia('(min-width: 47.5rem)').matches)
  const away = wide ? { opacity: 0, scale: 0.95, y: 12 } : { y: '100%' }
  return (
    <DialogPrimitive.Root open={present} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal forceMount>
        <DialogPrimitive.Overlay forceMount asChild>
          <motion.div data-slot="dialog-overlay" className="fixed inset-0 z-50 bg-foreground/55"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} />
        </DialogPrimitive.Overlay>
        <DialogPrimitive.Content forceMount asChild aria-describedby={undefined}
          onInteractOutside={(e) => form && e.preventDefault()}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            if (opener.current instanceof HTMLElement) opener.current.focus({ preventScroll: true })
          }}>
          <motion.div
            data-slot="dialog-content"
            className={cn('fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col overflow-hidden rounded-t-3xl bg-card text-card-foreground outline-none md:inset-0 md:m-auto md:h-fit md:w-[500px] md:rounded-3xl', className)}
            initial={away}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ ...away, transition: { duration: 0.18, ease: 'easeIn' } }}
            transition={{ type: 'spring', duration: 0.4, bounce: wide ? 0.2 : 0 }}
          >
            {children}
          </motion.div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title data-slot="dialog-title" className={cn('text-[1.35rem] wrap-anywhere outline-none', className)} {...props} />
}

export { Dialog, DialogTitle }
