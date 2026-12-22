import { CircleCheckIcon } from 'lucide-react'
import { Toaster as Sonner } from 'sonner'

const Toaster = () => (
  <Sonner
    position="bottom-center"
    theme="light"
    duration={3500}
    offset={32}
    mobileOffset={{ bottom: 'calc(76px + env(safe-area-inset-bottom))' }}
    icons={{ success: <CircleCheckIcon className="size-5 text-mango" /> }}
    toastOptions={{
      unstyled: true,
      classNames: { toast: 'flex w-full items-center gap-2.5 rounded-xl bg-foreground px-4.5 py-3.5 font-sans text-base font-[650] text-white' },
    }}
  />
)

export { Toaster }
