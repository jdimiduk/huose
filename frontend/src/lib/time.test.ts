import { localInputToIso, relative, toLocalInput } from './time'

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
