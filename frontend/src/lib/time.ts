/** Value of an <input type="datetime-local"> ("2026-03-01T09:30") -> ISO string with the
 * browser's UTC offset, which the API requires (it rejects naive datetimes). */
export function localInputToIso(value: string): string | null {
  if (!value) return null
  const date = new Date(value) // parsed as local time
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

/** Date -> value for <input type="datetime-local"> in local time. */
export function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  )
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
]

/** "in 3 hours", "2 days ago", "now". */
export function relative(iso: string, now: Date = new Date()): string {
  const diff = new Date(iso).getTime() - now.getTime()
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  for (const [unit, ms] of UNITS) {
    if (Math.abs(diff) >= ms) return rtf.format(Math.round(diff / ms), unit)
  }
  return 'now'
}

/** "Sat, Mar 7, 9:00 AM" in the browser's timezone (or a given one). */
export function formatDateTime(iso: string, timeZone?: string): string {
  return new Date(iso).toLocaleString('en', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  })
}

export function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

const DURATION_RE = /^P(?:(\d+(?:\.\d+)?)W)?(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/

/** ISO-8601 duration as the API returns it ("P1D", "PT4H", "P1DT2H30M") -> seconds.
 * Returns null for anything it can't parse. */
export function parseIsoDuration(iso: string | null): number | null {
  if (!iso) return null
  const m = DURATION_RE.exec(iso)
  if (!m || iso === 'P' || iso.endsWith('T')) return null
  const [w, d, h, min, s] = m.slice(1).map((x) => Number(x ?? 0))
  return Math.round(w * 604800 + d * 86400 + h * 3600 + min * 60 + s)
}

/** Seconds -> "1 day 2 hours", "30 minutes". */
export function formatDuration(seconds: number): string {
  const parts: string[] = []
  let rest = Math.round(seconds)
  for (const [unit, size] of [
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ] as const) {
    const n = Math.floor(rest / size)
    if (n) parts.push(`${n} ${unit}${n === 1 ? '' : 's'}`)
    rest -= n * size
  }
  if (rest || !parts.length) parts.push(`${rest} second${rest === 1 ? '' : 's'}`)
  return parts.join(' ')
}
