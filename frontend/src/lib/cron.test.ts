import { DEFAULT_RECURRENCE, describe as describeRecurrence, fromCron, toCron } from './cron'

describe('cron presets', () => {
  it('builds cron strings from presets', () => {
    expect(toCron({ ...DEFAULT_RECURRENCE, frequency: 'daily', time: '07:05' })).toBe('5 7 * * *')
    expect(toCron({ ...DEFAULT_RECURRENCE, frequency: 'weekly', time: '18:30', weekdays: [5, 1, 1] })).toBe(
      '30 18 * * 1,5',
    )
    expect(toCron({ ...DEFAULT_RECURRENCE, frequency: 'monthly', time: '09:00', monthDay: 15 })).toBe('0 9 15 * *')
    expect(toCron({ ...DEFAULT_RECURRENCE, frequency: 'custom', custom: ' */5 * * * * ' })).toBe('*/5 * * * *')
  })

  it('round-trips presets through fromCron', () => {
    for (const cron of ['5 7 * * *', '30 18 * * 1,5', '0 9 15 * *']) {
      expect(toCron(fromCron(cron))).toBe(cron)
    }
    expect(fromCron('30 18 * * 1,5')).toMatchObject({ frequency: 'weekly', time: '18:30', weekdays: [1, 5] })
  })

  it('treats anything else as custom', () => {
    for (const cron of ['*/5 * * * *', '0 9 * 1 *', '0 9 * * 1-5', 'nonsense']) {
      expect(fromCron(cron)).toMatchObject({ frequency: 'custom', custom: cron })
    }
  })

  it('describes recurrences', () => {
    expect(describeRecurrence(fromCron('0 9 * * 1,3'))).toBe('Every Mon, Wed at 09:00')
    expect(describeRecurrence(fromCron('0 9 1 * *'))).toBe('Monthly on day 1 at 09:00')
  })
})
