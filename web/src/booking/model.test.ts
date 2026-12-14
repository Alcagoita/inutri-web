// Made-up data only.
import { placeLabel, readBookingRoute, refusalMessage, slotLocations, slotsByDay, windowRange, type PublicSlot } from './model'

const slot = (starts_at: string, over: Partial<PublicSlot> = {}): PublicSlot => ({
  starts_at, ends_at: starts_at, location_id: 'l1', location_kind: 'in_person', location_name: 'Consultório Exemplo', ...over,
})

it('reads the page and the confirmation addresses', () => {
  expect(readBookingRoute('#/marcar/nutri-exemplo')).toEqual({ slug: 'nutri-exemplo', token: null })
  expect(readBookingRoute('#/marcar/nutri-exemplo/confirmar/abc')).toEqual({ slug: 'nutri-exemplo', token: 'abc' })
  expect(readBookingRoute('#/marcar')).toEqual({ slug: '', token: null })
  expect(readBookingRoute('#/agenda')).toBeNull()
  expect(readBookingRoute('')).toBeNull()
})

it('opens windows of 14 Lisbon days, the first from now', () => {
  const now = new Date('2026-12-14T15:20:00Z')
  expect(windowRange(0, now)).toEqual({ from: '2026-12-14T15:20:00.000Z', to: '2026-12-28T00:00:00.000Z' })
  expect(windowRange(1, now)).toEqual({ from: '2026-12-28T00:00:00.000Z', to: '2027-01-11T00:00:00.000Z' })
  // Summer time: Lisbon's midnight is 23:00 UTC.
  expect(windowRange(1, new Date('2027-06-01T10:00:00Z')).from).toBe('2027-06-14T23:00:00.000Z')
})

it('groups the times by Lisbon day and lists each place once', () => {
  const online = slot('2026-12-15T09:00:00Z', { location_id: 'l2', location_kind: 'online', location_name: 'Sala da Nutri' })
  const list = [slot('2026-12-15T10:00:00Z'), online, slot('2026-12-14T10:00:00Z')]
  expect(slotsByDay(list).map((d) => [d.date, d.slots.length])).toEqual([['2026-12-14', 1], ['2026-12-15', 2]])
  expect(slotsByDay(list)[1].slots[0]).toBe(online)
  expect(slotLocations(list)).toEqual([{ id: 'l1', label: 'Consultório Exemplo' }, { id: 'l2', label: 'Online' }])
  expect(placeLabel(online)).toBe('Online')
})

it('has a message for every refusal', () => {
  expect(refusalMessage('taken')).toMatch(/ocupada/)
  expect(refusalMessage(undefined)).toMatch(/Tenta outra vez/)
})
