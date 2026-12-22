import * as React from 'react'
import { cn } from 'cn'
import { ChevronDownIcon } from 'lucide-react'

/** The browser's own picker, which phones show full size. `className` styles the outer box. */
function NativeSelect({ className, ...props }: React.ComponentProps<'select'>) {
  return (
    <div data-slot="native-select-wrapper" className={cn('relative w-full font-normal', className)}>
      <select
        data-slot="native-select"
        className="h-11 w-full min-w-0 cursor-pointer appearance-none rounded-xl border border-input bg-card py-2 pr-10 pl-3 text-base text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring"
        style={{ font: 'inherit' }}
        {...props}
      />
      <ChevronDownIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
    </div>
  )
}

export { NativeSelect }
