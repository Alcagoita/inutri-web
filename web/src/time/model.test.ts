import { describe, expect, it } from 'vitest'
import { clockTime, filterSlots, isTime, nearestSlot, normalizeTime, openingSlot, timeSlots } from './model'

const SLOTS = timeSlots()

describe('timeSlots', () => {
  it('lists every 30 minutes from 07:00 to 22:00, both included', () => {
    expect(SLOTS[0]).toBe('07:00')
    expect(SLOTS[1]).toBe('07:30')
    expect(SLOTS.at(-1)).toBe('22:00')
    expect(SLOTS).toHaveLength(31)
  })
})

describe('isTime and normalizeTime', () => {
  it('accepts HH:MM from 00:00 to 23:59 only', () => {
    expect(isTime('09:15')).toBe(true)
    expect(isTime('23:59')).toBe(true)
    expect(isTime('9:15')).toBe(false)
    expect(isTime('24:00')).toBe(false)
    expect(isTime('12:60')).toBe(false)
  })

  it('tidies times typed without the leading zero or the colon, and keeps anything else as typed', () => {
    expect(normalizeTime('9:15')).toBe('09:15')
    expect(normalizeTime('915')).toBe('09:15')
    expect(normalizeTime('1430')).toBe('14:30')
    expect(normalizeTime(' 08:00 ')).toBe('08:00')
    expect(normalizeTime('25:00')).toBe('25:00')
    expect(normalizeTime('ab')).toBe('ab')
    expect(normalizeTime('')).toBe('')
  })
})

describe('filterSlots', () => {
  it('narrows the list while typing, with or without the leading zero', () => {
    expect(filterSlots(SLOTS, '09')).toEqual(['09:00', '09:30'])
    expect(filterSlots(SLOTS, '9')).toEqual(['09:00', '09:30'])
    expect(filterSlots(SLOTS, '09:3')).toEqual(['09:30'])
    expect(filterSlots(SLOTS, '2')).toEqual(['20:00', '20:30', '21:00', '21:30', '22:00'])
  })

  it('keeps the whole list for an empty field or a complete time', () => {
    expect(filterSlots(SLOTS, '')).toBe(SLOTS)
    expect(filterSlots(SLOTS, '09:15')).toBe(SLOTS)
  })

  it('gives nothing for text that no slot starts with', () => {
    expect(filterSlots(SLOTS, '5')).toEqual([])
    expect(filterSlots(SLOTS, 'x')).toEqual([])
  })
})

describe('nearestSlot and openingSlot', () => {
  const now = new Date(2026, 11, 14, 13, 50)

  it('finds the nearest slot, the earlier one on a tie', () => {
    expect(SLOTS[nearestSlot(SLOTS, '09:10')]).toBe('09:00')
    expect(SLOTS[nearestSlot(SLOTS, '09:15')]).toBe('09:00')
    expect(SLOTS[nearestSlot(SLOTS, '09:20')]).toBe('09:30')
    expect(SLOTS[nearestSlot(SLOTS, '05:00')]).toBe('07:00')
    expect(SLOTS[nearestSlot(SLOTS, '23:30')]).toBe('22:00')
    expect(nearestSlot([], '09:00')).toBe(-1)
  })

  it('opens near the time in the field, else near the clock, else on the first match', () => {
    expect(clockTime(now)).toBe('13:50')
    expect(SLOTS[openingSlot(SLOTS, '10:40', now)]).toBe('10:30')
    expect(SLOTS[openingSlot(SLOTS, '', now)]).toBe('14:00')
    expect(openingSlot(filterSlots(SLOTS, '1'), '1', now)).toBe(0)
    expect(openingSlot([], '', now)).toBe(-1)
  })
})
