// The waiting list's rules (INU-97). Made-up data only.
import { dateIsOver, liveOffer, offerRange, offerTimes, sortWaitlist, timeLabel, type WaitlistEntry } from './model'

const NOW = new Date('2026-12-14T12:00:00.000Z')
const entry = (over: Partial<WaitlistEntry> = {}): WaitlistEntry => ({
  id: 'w1', patient_id: 'p1', consult_type_id: 't1', until_date: '2026-12-22', created_at: '2026-12-10T10:00:00+00:00',
  status: 'waiting', offered_at: null, offered_starts_at: null, ...over,
})

describe('waiting list', () => {
  it('keeps the order they joined', () => {
    const list = [entry({ id: 'b', created_at: '2026-12-11T10:00:00+00:00' }), entry({ id: 'a' }), entry({ id: 'c', created_at: '2026-12-09T10:00:00.5+00:00' })]
    expect(sortWaitlist(list).map((e) => e.id)).toEqual(['c', 'a', 'b'])
  })

  it('shows an offer only while its time is to come', () => {
    const offered = entry({ status: 'offered', offered_at: '2026-12-14T09:00:00+00:00', offered_starts_at: '2026-12-18T10:00:00+00:00' })
    expect(liveOffer(offered, NOW)).toBe('2026-12-18T10:00:00+00:00')
    expect(liveOffer({ ...offered, offered_starts_at: '2026-12-14T11:00:00+00:00' }, NOW)).toBeNull()
    expect(liveOffer(entry(), NOW)).toBeNull()
  })

  it('looks for times from now to the start of her date in Lisbon, at most 92 days', () => {
    expect(offerRange(entry(), NOW)).toEqual({ from: NOW.toISOString(), to: '2026-12-22T00:00:00.000Z' })
    expect(offerRange(entry({ until_date: '2027-06-01' }), NOW).to).toBe('2027-03-16T12:00:00.000Z')
    const summer = new Date('2027-06-01T12:00:00.000Z')
    expect(offerRange(entry({ until_date: '2027-06-10' }), summer).to).toBe('2027-06-09T23:00:00.000Z')
  })

  it('knows when her date has come', () => {
    expect(dateIsOver(entry(), '2026-12-21')).toBe(false)
    expect(dateIsOver(entry(), '2026-12-22')).toBe(true)
  })

  it('joins a time free in two places into one choice, earliest first', () => {
    const slot = (starts_at: string, location_id: string) => ({ starts_at, ends_at: starts_at, location_id })
    expect(
      offerTimes([slot('2026-12-18T11:00:00+00:00', 'l1'), slot('2026-12-18T10:00:00+00:00', 'l1'), slot('2026-12-18T10:00:00+00:00', 'l2')]),
    ).toEqual([
      { starts_at: '2026-12-18T10:00:00.000Z', location_ids: ['l1', 'l2'] },
      { starts_at: '2026-12-18T11:00:00.000Z', location_ids: ['l1'] },
    ])
  })

  it('says the day and the time', () => {
    expect(timeLabel('2026-12-18T10:00:00.000Z')).toBe('sexta-feira, 18 de dezembro, às 10:00')
  })
})
