import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { cn } from 'cn'
import { motion, useInView } from 'motion/react'
import { signedTicks, smoothPath } from './lib/chart'
import { Count, useSweep } from './motion'

export type Hue = 'grape' | 'mint' | 'mango' | 'lychee' | 'ghost'
export interface Series {
  name: string
  hue: Hue
  /** null leaves a gap at the end, for days that have not happened yet */
  values: (number | null)[]
}
/** Bands can recolor a chart by setting these variables on a parent. */
const hues: Record<Hue, string> = {
  grape: 'var(--chart-1)', mint: 'var(--chart-2)', lychee: 'var(--chart-3)', mango: 'var(--chart-4)', ghost: 'var(--chart-5)',
}
const tick = 'fill-muted-foreground text-[12.5px] tabular-nums'

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const axis = (n: number) => (Math.abs(n) >= 10000 ? compact.format(n) : n.toLocaleString('en'))

export function Legend({ series, line }: { series: Series[]; line?: boolean }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[0.9rem]">
      {series.map((s) => (
        <li key={s.name}>
          <i className={cn('mr-1.5 inline-block', line ? 'h-1 w-4.5 rounded-full align-middle' : 'size-[11px] rounded-[3px]')} style={{ background: hues[s.hue] }} />
          {s.name}
        </li>
      ))}
    </ul>
  )
}

/**
 * One plot, three shapes: `wave` (smooth areas), `stack` and `group` (columns).
 * Hover, touch, or arrow keys move the readout. With onSelect, a click or Enter picks that position.
 */
export function Plot({
  shape, label, x, titles = x, series, format, whole, height = 240, bleed, labelled, selected, onSelect, className,
}: {
  shape: 'wave' | 'stack' | 'group'
  label: string
  x: string[]
  titles?: string[]
  series: Series[]
  format: (n: number) => string
  whole?: boolean
  height?: number
  /** Runs edge to edge with no value axis; the tooltip carries the values. */
  bleed?: boolean
  /** Writes the value above each point. Points sit inside the edges and the wave runs on past them. */
  labelled?: boolean
  selected?: number
  onSelect?: (index: number) => void
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [at, setAt] = useState<number | null>(null)
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width))
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [])

  const count = x.length
  const left = bleed ? 0 : 46, right = bleed ? 0 : 10, top = labelled ? 58 : 16, bottom = bleed ? 38 : 28
  const plotW = Math.max(0, width - left - right), plotH = height - top - bottom
  let high = 0
  let low = 0
  x.forEach((_, i) => {
    const values = series.map((s) => s.values[i] ?? 0)
    if (shape === 'stack') {
      high = Math.max(high, values.reduce((n, value) => n + Math.max(0, value), 0))
      low = Math.min(low, values.reduce((n, value) => n + Math.min(0, value), 0))
    } else {
      high = Math.max(high, ...values)
      low = Math.min(low, ...values)
    }
  })
  const marks = signedTicks(low, high, whole)
  const peak = bleed ? Math.max(high, 1) : marks.at(-1)!
  const floor = bleed ? low : marks[0]!
  const span = peak - floor
  const seen = useInView(box, { once: true, amount: 0.25 })
  const heights = useSweep(series.map((s) => s.values.map((v) => (v ?? 0) / span)), seen && width > 0)
  const at01 = (h: number) => top + plotH * (1 - h + floor / span)
  const y = (n: number) => at01(n / span)
  const band = plotW / Math.max(1, count)
  const wave = shape === 'wave'
  const spread = wave && !labelled
  const px = (i: number) => (spread ? left + (count === 1 ? plotW / 2 : (plotW * i) / (count - 1)) : left + band * (i + 0.5))
  // Leave room for the widest label. Edge labels are pulled inward, so an edge-to-edge chart needs more.
  const room = Math.max(...x.map((t) => t.length)) * 7.5 + (labelled ? 32 : bleed ? 60 : 12)
  const skip = Math.max(1, Math.ceil((room * Math.max(1, spread ? count - 1 : count)) / Math.max(1, plotW)))
  const active = at !== null && at < count ? at : null

  function near(e: PointerEvent) {
    const offset = e.clientX - box.current!.getBoundingClientRect().left - left
    const i = spread ? Math.round((offset / plotW) * (count - 1)) : Math.floor(offset / band)
    return Math.max(0, Math.min(count - 1, i || 0))
  }
  function key(e: KeyboardEvent) {
    const from = active ?? selected ?? count - 1
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: count - 1 }[e.key]
    if (to !== undefined) {
      e.preventDefault()
      setAt(Math.max(0, Math.min(count - 1, to)))
    } else if (e.key === 'Escape') setAt(null)
    else if (onSelect && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      onSelect(from)
    }
  }

  const barW = Math.min(24, (band * 0.66) / (shape === 'group' ? series.length : 1))
  return (
    <div
      ref={box}
      data-slot="plot"
      className={cn('relative min-w-0 touch-pan-y rounded-lg', onSelect && 'cursor-pointer', className)}
      style={{ height }}
      tabIndex={0}
      role="group"
      aria-label={label + '. Use the arrow keys to read values.'}
      onPointerMove={(e) => setAt(near(e))}
      onPointerDown={(e) => setAt(near(e))}
      onPointerLeave={() => setAt(null)}
      onBlur={() => setAt(null)}
      onKeyDown={key}
      onClick={(e) => onSelect?.(near(e as unknown as PointerEvent))}
    >
      {width > 0 && (
        <svg width={width} height={height} aria-hidden="true" className={bleed ? 'block overflow-hidden' : 'block overflow-visible'}>
          {!bleed && marks.map((m) => (
            <g key={m}>
              <line className="stroke-border" x1={left} x2={width - right} y1={y(m)} y2={y(m)} />
              <text className={tick} x={left - 8} y={y(m) + 4} textAnchor="end">{axis(m)}</text>
            </g>
          ))}
          {!wave && active !== null && <rect className="fill-accent" x={left + band * active} y={top} width={band} height={plotH} />}
          {labelled && selected !== undefined && (
            <motion.rect className="fill-white/10" y={0} height={height} initial={false} animate={{ attrX: left + band * selected, width: band }} transition={{ type: 'spring', duration: 0.5, bounce: 0.1 }} />
          )}
          {wave && series.map((s, j) => {
            const points = s.values.flatMap((v, i): [number, number][] => (v === null ? [] : [[px(i), at01(heights[j]![i]!)]]))
            if (!points.length) return null
            if (labelled) {
              points.unshift([0, points[0]![1]])
              points.push([width, points.at(-1)![1]])
            }
            const line = smoothPath(points)
            const floor = bleed ? height : y(0)
            return (
              <g key={s.name} >
                {points.length > 1 && <path fill={hues[s.hue]} opacity={bleed ? (s.hue === 'ghost' ? 0.55 : 1) : 0.14} d={`${line}L${points.at(-1)![0]},${floor}L${points[0]![0]},${floor}Z`} />}
                <path fill="none" stroke={hues[s.hue]} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" d={line} />
                {points.length === 1 && <circle fill={hues[s.hue]} className="stroke-card" strokeWidth={2} cx={points[0]![0]} cy={points[0]![1]} r={5} />}
              </g>
            )
          })}
          {!wave && x.map((_, i) => {
            let positiveBase = 0
            let negativeBase = 0
            return series.map((s, j) => {
              const v = heights[j]![i]!
              if (!v) return null
              const stack = shape === 'stack'
              const from = stack ? (v > 0 ? positiveBase : negativeBase) : 0
              if (v > 0) positiveBase += v
              else negativeBase += v
              const last = !stack || series.slice(j + 1).every((n) => Math.sign(n.values[i] ?? 0) !== Math.sign(v))
              const bx = stack ? px(i) - barW / 2 : px(i) + (j - series.length / 2) * (barW + 2) + 1
              const extent = Math.abs(at01(from) - at01(from + v))
              const h = extent - (from ? Math.min(2, extent / 3) : 0)
              const r = last ? Math.min(4, h, barW / 2) : 0
              const t = v > 0 ? at01(from + v) : at01(from + v) - h
              return (
                <rect key={s.name + i} fill={hues[s.hue]}
                  className={cn('transition-opacity duration-300', selected !== undefined && selected !== i && 'opacity-45')}
                  x={bx} y={t} width={barW} height={h} rx={r} />
              )
            })
          })}
          {wave && selected !== undefined && series.map((s, j) => s.values[selected] != null && (
            <circle key={s.name} fill={labelled ? '#fff' : hues[s.hue]} className={labelled ? 'stroke-berry' : 'stroke-card'} strokeWidth={labelled ? 3 : 2} cx={px(selected)} cy={at01(heights[j]![selected]!)} r={6} />
          ))}
          {labelled && series[0]!.values.map((v, i) => v !== null && (i === selected || ((count - 1 - i) % skip === 0 && Math.abs(i - (selected ?? -skip)) >= skip)) && (
            <text key={'v' + i} className={cn('stroke-berry font-semibold tabular-nums [paint-order:stroke]', i === selected ? 'fill-white text-[17px] font-extrabold' : 'fill-[#dccbe9] text-[14px]')}
              strokeWidth={5} strokeLinejoin="round" x={px(i)} y={at01(heights[0]![i]!) - 16} textAnchor="middle">{format(v)}</text>
          ))}
          {wave && active !== null && (
            <>
              <line className={cn('opacity-50', labelled ? 'stroke-berry' : 'stroke-foreground')} x1={px(active)} x2={px(active)} y1={top - 8} y2={bleed ? height - 30 : y(0)} />
              {series.map((s) => s.values[active] != null && (
                <circle key={s.name} fill={labelled ? '#fff' : hues[s.hue]} className={labelled ? 'stroke-berry' : 'stroke-card'} strokeWidth={labelled ? 3 : 2} cx={px(active)} cy={y(s.values[active]!)} r={5} />
              ))}
            </>
          )}
          {x.map((text, i) => (count - 1 - i) % skip === 0 && (
            <text key={i} className={cn(tick, labelled ? 'fill-[#5a3a00] text-[14px] font-semibold' : bleed && 'fill-white', i === selected && 'fill-foreground font-extrabold')} y={height - 9}
              x={bleed && !labelled ? Math.max(20, Math.min(width - 20, px(i))) : px(i)}
              textAnchor={labelled ? 'middle' : bleed && i === count - 1 ? 'end' : bleed && i === 0 ? 'start' : wave && !bleed && i === count - 1 && count > 1 ? 'end' : 'middle'}>{text}</text>
          ))}
        </svg>
      )}
      <div data-slot="tooltip" role="status" className={cn('pointer-events-none absolute top-0 z-10 w-max max-w-[230px] rounded-[10px] px-3 py-2 text-[0.9rem]', labelled ? 'bg-white text-foreground' : 'bg-foreground text-white')} hidden={active === null}
        style={active === null ? undefined : px(active) < width / 2 ? { left: px(active) + 16 } : { right: width - px(active) + 16 }}>
        {active !== null && (
          <>
            <small className={labelled ? '' : 'text-[#d5c4e2]'}>{titles[active]}</small>
            {series.map((s) => s.values[active] != null && (
              <p key={s.name}><i className="mr-2 inline-block h-1 w-3.5 rounded-full align-middle" style={{ background: labelled ? hues[s.hue] : `color-mix(in oklab, ${hues[s.hue]}, white 45%)` }} /><b className="text-base">{format(s.values[active]!)}</b> {s.name}</p>
            ))}
          </>
        )}
      </div>
    </div>
  )
}

/** Ranked horizontal bars. Every bar carries its value, so it needs no axis. */
export function RankBars({ rows, hue, format, empty }: {
  rows: { name: string; note?: string; value: number }[]
  hue: Hue
  format: (n: number) => string
  empty: ReactNode
}) {
  const peak = Math.max(1, ...rows.map((r) => r.value))
  if (!rows.length) return <p className="py-4 text-muted-foreground">{empty}</p>
  return (
    <ul className="grid gap-3.5">
      {rows.map((r, i) => (
        <motion.li layout="position" key={r.name + (r.note ?? '')} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-4 gap-y-1.5"
          transition={{ type: 'spring', duration: 0.5, bounce: 0.1 }}>
          <span className="font-semibold wrap-anywhere">{r.name}{r.note && <small className="ml-2 inline">{r.note}</small>}</span>
          <b><Count value={r.value} format={format} /></b>
          <i className="col-span-full h-2.5 rounded-r-[5px] bg-muted">
            <motion.i className="block h-full rounded-r-[5px]" style={{ background: hues[hue] }}
              initial={{ width: 0 }} whileInView={{ width: `${(Math.max(0, r.value) / peak) * 100}%` }} viewport={{ once: true }}
              transition={{ duration: 0.7, delay: i * 0.06, ease: [0.16, 1, 0.3, 1] }} />
          </i>
        </motion.li>
      ))}
    </ul>
  )
}
