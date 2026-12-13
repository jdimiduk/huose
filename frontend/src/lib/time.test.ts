import { formatDuration, localInputToIso, parseIsoDuration, relative, toLocalInput } from './time'

describe('time helpers', () => {
  it('converts datetime-local values to absolute ISO strings', () => {
    expect(localInputToIso('')).toBeNull()
    expect(localInputToIso('garbage')).toBeNull()
    const iso = localInputToIso('2026-03-01T09:30')!
    expect(iso).toMatch(/Z$/)
    expect(toLocalInput(new Date(iso))).toBe('2026-03-01T09:30')
  })

  it('formats relative times', () => {
    const now = new Date('2026-03-10T12:00:00Z')
    expect(relative('2026-03-10T15:00:00Z', now)).toBe('in 3 hours')
    expect(relative('2026-03-08T12:00:00Z', now)).toBe('2 days ago')
    expect(relative('2026-03-10T11:58:00Z', now)).toBe('2 minutes ago')
    expect(relative('2026-03-10T12:00:20Z', now)).toBe('now')
  })
})

describe('durations', () => {
  it('parses ISO-8601 durations from the API', () => {
    expect(parseIsoDuration('P1D')).toBe(86400)
    expect(parseIsoDuration('PT4H')).toBe(14400)
    expect(parseIsoDuration('P1DT2H30M')).toBe(95400)
    expect(parseIsoDuration('PT90S')).toBe(90)
    expect(parseIsoDuration('P1W')).toBe(604800)
    for (const bad of [null, '', 'P', 'PT', '1 day', 'P1H']) expect(parseIsoDuration(bad)).toBeNull()
  })

  it('formats seconds for people', () => {
    expect(formatDuration(86400)).toBe('1 day')
    expect(formatDuration(95400)).toBe('1 day 2 hours 30 minutes')
    expect(formatDuration(7200)).toBe('2 hours')
    expect(formatDuration(45)).toBe('45 seconds')
  })
})
