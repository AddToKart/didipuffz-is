import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from 'cn'
import { Slot } from 'radix-ui'

const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl text-base font-[650] whitespace-nowrap transition-[background-color,color,scale] duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.96] disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[18px]",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-[#471569]',
        destructive: 'bg-destructive text-white hover:bg-destructive/90',
        outline: 'border bg-card hover:bg-accent',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-primary hover:text-primary-foreground',
        ghost: 'text-primary hover:bg-accent',
        /** For dark bands. */
        glass: 'bg-white/12 text-white hover:bg-white/22',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'min-h-11 px-4.5',
        sm: 'min-h-11 px-3',
        chip: 'min-h-10 px-3 text-[0.92rem]',
        lg: 'min-h-[52px] px-5 text-[1.05rem]',
        icon: 'size-11',
        inline: 'min-h-11 px-0',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'button'
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />
}

export { Button, buttonVariants }
