import * as React from 'react'
import { cn } from 'cn'

/** 16px text keeps iPhones from zooming in on focus. */
const field = 'w-full min-w-0 rounded-xl border border-input bg-card px-3 py-2 text-base font-normal outline-none transition-shadow placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-45'

function Input({ className, ...props }: React.ComponentProps<'input'>) {
  return <input data-slot="input" className={cn(field, 'h-11', className)} {...props} />
}

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return <textarea data-slot="textarea" className={cn(field, 'resize-y', className)} {...props} />
}

export { Input, Textarea }
