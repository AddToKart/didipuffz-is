import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { animate, AnimatePresence, motion, useReducedMotion } from 'motion/react'

/** A number that counts from its old value to the new one. */
export function Count({ value, format }: { value: number; format: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const shown = useRef(0)
  const still = useReducedMotion()
  const text = format(value)
  useLayoutEffect(() => {
    const node = ref.current!
    const from = shown.current
    if (still || from === value) {
      shown.current = value
      return
    }
    node.textContent = format(Math.round(from))
    const run = animate(from, value, {
      duration: 0.8,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (n) => {
        shown.current = n
        node.textContent = format(Math.round(n))
      },
      onComplete: () => {
        shown.current = value
        node.textContent = text
      },
    })
    return () => run.stop()
    // `text` stands in for `format`, which is a new function on every render.
  }, [value, text, still])
  return <span ref={ref} className="tabular-nums">{text}</span>
}

/** Opens and closes its content by height. Cancels the 1rem grid gap above it while closed. */
export function Reveal({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          className="-mx-1 -mt-4 overflow-hidden"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        >
          <div className="grid gap-4 px-1 pt-4 pb-1">{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3

/**
 * Chart heights, from 0 to 1. They rise from the baseline, sweeping left to right, and flow
 * from the old shape to the new one when the numbers change. Waits until `ready`.
 */
export function useSweep(target: number[][], ready: boolean) {
  const still = useReducedMotion()
  const key = JSON.stringify(target)
  const flat = () => target.map((s) => s.map(() => 0))
  const [shown, setShown] = useState(flat)
  const live = useRef(shown)
  const fits = (a: number[][]) => a.length === target.length && a.every((s, i) => s.length === target[i]!.length)
  useEffect(() => {
    if (!ready || still) return
    const from = fits(live.current) ? live.current : flat()
    const run = animate(0, 1, {
      duration: 0.9,
      ease: 'linear',
      onUpdate: (t) => {
        live.current = target.map((s, j) =>
          s.map((v, i) => {
            const delay = s.length > 1 ? (0.45 * i) / (s.length - 1) : 0
            const old = from[j]![i]!
            return old + (v - old) * ease(t * 1.45 - delay)
          }),
        )
        setShown(live.current)
      },
    })
    return () => run.stop()
    // `key` stands in for `target`, which is a new array on every render.
  }, [key, ready, still])
  if (still) return target
  return fits(shown) ? shown : flat()
}
