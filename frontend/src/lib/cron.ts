// Friendly recurrence presets <-> 5-field cron strings (minute hour day-of-month month day-of-week).

export type Frequency = 'daily' | 'weekly' | 'monthly' | 'custom'

export interface Recurrence {
  frequency: Frequency
  time: string // "HH:MM"
  weekdays: number[] // 0 = Sunday … 6 = Saturday (weekly)
  monthDay: number // 1–31 (monthly)
  custom: string // raw cron (custom)
}

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export const DEFAULT_RECURRENCE: Recurrence = {
  frequency: 'daily',
  time: '09:00',
  weekdays: [1],
  monthDay: 1,
  custom: '0 9 * * *',
}

function timeParts(time: string): [number, number] {
  const [h, m] = time.split(':').map(Number)
  return [Number.isFinite(h) ? h : 0, Number.isFinite(m) ? m : 0]
}

export function toCron(r: Recurrence): string {
  if (r.frequency === 'custom') return r.custom.trim()
  const [hour, minute] = timeParts(r.time)
  switch (r.frequency) {
    case 'daily':
      return `${minute} ${hour} * * *`
    case 'weekly': {
      const days = [...new Set(r.weekdays)].sort((a, b) => a - b)
      return `${minute} ${hour} * * ${days.length ? days.join(',') : '*'}`
    }
    case 'monthly':
      return `${minute} ${hour} ${r.monthDay} * *`
  }
}

const NUM = /^\d+$/

/** Best-effort parse of a cron string back into a preset; anything else is "custom". */
export function fromCron(cron: string): Recurrence {
  const custom = { ...DEFAULT_RECURRENCE, frequency: 'custom' as const, custom: cron }
  const fields = cron.trim().split(/\s+/)
  if (fields.length !== 5) return custom
  const [minute, hour, dom, month, dow] = fields
  if (!NUM.test(minute) || !NUM.test(hour) || month !== '*') return custom
  const time = `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`
  if (dom === '*' && dow === '*') return { ...DEFAULT_RECURRENCE, frequency: 'daily', time }
  if (dom === '*' && /^\d(,\d)*$/.test(dow)) {
    const weekdays = dow.split(',').map(Number)
    if (weekdays.every((d) => d <= 6)) {
      return { ...DEFAULT_RECURRENCE, frequency: 'weekly', time, weekdays }
    }
  }
  if (NUM.test(dom) && dow === '*' && Number(dom) >= 1 && Number(dom) <= 31) {
    return { ...DEFAULT_RECURRENCE, frequency: 'monthly', time, monthDay: Number(dom) }
  }
  return custom
}

/** Short human description, e.g. "Every Mon, Wed at 09:00". */
export function describe(r: Recurrence): string {
  switch (r.frequency) {
    case 'daily':
      return `Every day at ${r.time}`
    case 'weekly':
      return r.weekdays.length
        ? `Every ${[...r.weekdays].sort((a, b) => a - b).map((d) => WEEKDAYS[d]).join(', ')} at ${r.time}`
        : `Every day at ${r.time}`
    case 'monthly':
      return `Monthly on day ${r.monthDay} at ${r.time}`
    case 'custom':
      return 'Custom schedule'
  }
}
