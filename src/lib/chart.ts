/** A smooth curve through the points that never rises above or dips below the real values (monotone cubic). */
export function smoothPath(points: [number, number][]) {
  if (!points.length) return ''
  const slope = points.slice(1).map(([x, y], i) => (y - points[i]![1]) / (x - points[i]![0]))
  const tangent = points.map((_, i) => {
    const a = slope[i - 1], b = slope[i]
    if (a === undefined || b === undefined) return a ?? b ?? 0
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
  })
  return points.slice(1).reduce((path, [x, y], i) => {
    const [px, py] = points[i]!
    const third = (x - px) / 3
    return `${path}C${px + third},${py + third * tangent[i]!} ${x - third},${y - third * tangent[i + 1]!} ${x},${y}`
  }, `M${points[0]![0]},${points[0]![1]}`)
}

/** Round axis values from zero up to at least `max`. */
export function ticks(max: number, whole = false) {
  max = Math.max(max, whole ? 4 : 1)
  const rough = max / 4
  const size = 10 ** Math.floor(Math.log10(rough))
  let step = [1, 2, 2.5, 5, 10].find((n) => n * size >= rough)! * size
  if (whole) step = Math.max(1, Math.ceil(step))
  const count = Math.ceil(max / step - 1e-9)
  return Array.from({ length: count + 1 }, (_, i) => i * step)
}

/** Use a common tick interval above and below zero when a report has losses. */
export function signedTicks(min: number, max: number, whole = false) {
  if (min >= 0) return ticks(max, whole)
  const step = ticks(max - min, whole)[1]!
  const first = Math.floor(min / step + 1e-9)
  const last = Math.ceil(max / step - 1e-9)
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step)
}
