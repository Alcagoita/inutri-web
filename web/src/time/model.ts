// The time field of the website (INU-107): a list every 30 minutes, and any time typed by hand.

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/** A time as "HH:MM", from 00:00 to 23:59. */
export function isTime(value: string): boolean {
  return TIME.test(value)
}

/** Minutes since midnight of an "HH:MM" time. */
export function toMinutes(time: string): number {
  const [h, m] = time.split(':')
  return Number(h) * 60 + Number(m)
}

function fromMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** The times every `step` minutes from `from` to `to`, both included: 07:00, 07:30, … 22:00 by default. */
export function timeSlots(from = '07:00', to = '22:00', step = 30): string[] {
  const slots: string[] = []
  for (let t = toMinutes(from); t <= toMinutes(to); t += step) slots.push(fromMinutes(t))
  return slots
}

/**
 * "9:15" and "915" become "09:15", "0930" becomes "09:30"; anything else is kept as typed, so that the
 * form's own check can point at it.
 */
export function normalizeTime(typed: string): string {
  const value = typed.trim()
  const withColon = /^(\d{1,2}):(\d{2})$/.exec(value)
  const digits = /^(\d{1,2})(\d{2})$/.exec(value)
  const parts = withColon ?? digits
  if (!parts) return value
  const time = `${parts[1].padStart(2, '0')}:${parts[2]}`
  return isTime(time) ? time : value
}

/**
 * The slots that match what is being typed: "1" gives 10:00 to 19:30, "09" and "9" give 09:00 and 09:30,
 * "09:3" gives 09:30. A complete time is not filtered out of a list it is not in (09:15): the whole list
 * stays, so the nearest slot can be shown.
 */
export function filterSlots(slots: string[], typed: string): string[] {
  const value = typed.trim()
  if (!value || isTime(normalizeTime(value))) return slots
  return slots.filter((s) => s.startsWith(value) || (s.startsWith('0') && s.slice(1).startsWith(value)))
}

/** The index of the slot nearest to `time` ("HH:MM"); earlier wins a tie. -1 for an empty list. */
export function nearestSlot(slots: string[], time: string): number {
  if (slots.length === 0) return -1
  const target = toMinutes(time)
  let best = 0
  for (let i = 1; i < slots.length; i++) {
    if (Math.abs(toMinutes(slots[i]) - target) < Math.abs(toMinutes(slots[best]) - target)) best = i
  }
  return best
}

/** "HH:MM" of a moment, in the browser's own time. */
export function clockTime(now: Date): string {
  return fromMinutes(now.getHours() * 60 + now.getMinutes())
}

/**
 * Where the list opens: on the slot nearest to the time in the field (or typed), else nearest to the clock.
 * While a partial time is typed, on the first slot that matches.
 */
export function openingSlot(slots: string[], value: string, now: Date): number {
  if (slots.length === 0) return -1
  const typed = normalizeTime(value)
  if (isTime(typed)) return nearestSlot(slots, typed)
  if (value.trim()) return 0
  return nearestSlot(slots, clockTime(now))
}
