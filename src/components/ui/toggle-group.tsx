import * as React from 'react'
import { cn } from 'cn'
import { motion } from 'motion/react'
import { ToggleGroup as ToggleGroupPrimitive } from 'radix-ui'

/** One choice out of a few. The highlight slides to the chosen option. */
function ToggleGroup<T extends string>({ label, options, value, onChange, className, pill = 'bg-card', chosen = '' }: {
  label: string
  options: Record<T, React.ReactNode>
  value: T
  onChange: (value: T) => void
  className?: string
  /** Classes for the sliding highlight, and for the text on it. */
  pill?: string
  chosen?: string
}) {
  const id = React.useId()
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      data-slot="toggle-group"
      aria-label={label}
      value={value}
      onValueChange={(v) => v && onChange(v as T)}
      className={cn('inline-flex max-w-full rounded-xl bg-muted p-[3px]', className)}
    >
      {(Object.keys(options) as T[]).map((key) => (
        <ToggleGroupPrimitive.Item
          key={key}
          value={key}
          data-slot="toggle-group-item"
          className={cn('relative min-h-[38px] flex-1 cursor-pointer rounded-[9px] px-3.5 text-[0.92rem] font-[650] whitespace-nowrap transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring', key === value && chosen)}
        >
          {key === value && (
            <motion.span layoutId={id} className={cn('absolute inset-0 rounded-[9px]', pill)} transition={{ type: 'spring', duration: 0.4, bounce: 0.18 }} />
          )}
          <span className="relative">{options[key]}</span>
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  )
}

export { ToggleGroup }
