import * as React from 'react'
import { cn } from 'cn'

function Card({ className, ...props }: React.ComponentProps<'section'>) {
  return (
    <section
      data-slot="card"
      className={cn('grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3.5 rounded-2xl bg-card p-5 text-card-foreground md:p-6', className)}
      {...props}
    />
  )
}

/** Title on the left, a legend or control on the right. */
function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-header" className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-2', className)} {...props} />
}

function CardTitle(props: React.ComponentProps<'h2'>) {
  return <h2 data-slot="card-title" {...props} />
}

export { Card, CardHeader, CardTitle }
