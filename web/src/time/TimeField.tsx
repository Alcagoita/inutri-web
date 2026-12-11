import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { filterSlots, isTime, normalizeTime, openingSlot, timeSlots } from './model'

const DEFAULT_SLOTS = timeSlots()

/**
 * The one time field of the website (INU-107): clicking or typing opens a list every 30 minutes, already on
 * the slot nearest to the field's time (or to the clock when empty); the list narrows while typing, and any
 * time typed by hand ("09:15") is kept. Arrows move, Enter picks, Esc closes; the mouse picks too.
 */
export function TimeField({
  id,
  value,
  onChange,
  invalid,
  slots = DEFAULT_SLOTS,
  now,
  'aria-label': ariaLabel,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  /** The form's own check refused the time. */
  invalid?: boolean
  slots?: string[]
  /** The clock, for tests; the list opens near it when the field is empty. */
  now?: Date
  'aria-label'?: string
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()
  const shown = filterSlots(slots, value)
  const visible = open && shown.length > 0
  const badFormat = value.trim() !== '' && !isTime(value)

  const show = (typed: string) => {
    const list = filterSlots(slots, typed)
    setActive(openingSlot(list, typed, now ?? new Date()))
    setOpen(true)
  }

  const pick = (slot: string) => {
    onChange(slot)
    setOpen(false)
  }

  useEffect(() => {
    if (!visible || active < 0) return
    const option = listRef.current?.children[active] as HTMLElement | undefined
    option?.scrollIntoView?.({ block: 'nearest' })
  }, [visible, active])

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!visible) return show(value)
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((i) => Math.min(shown.length - 1, Math.max(0, i + step)))
    } else if (e.key === 'Enter' && visible && active >= 0) {
      e.preventDefault()
      pick(shown[active])
    } else if (e.key === 'Escape' && visible) {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <div className="time-field">
      <input
        id={id}
        type="text"
        role="combobox"
        inputMode="numeric"
        autoComplete="off"
        placeholder="HH:MM"
        maxLength={5}
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={visible}
        aria-controls={listId}
        aria-activedescendant={visible && active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || badFormat}
        value={value}
        onClick={() => !visible && show(value)}
        onFocus={() => show(value)}
        onChange={(e) => {
          onChange(e.target.value)
          show(e.target.value)
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setOpen(false)
          const tidy = normalizeTime(value)
          if (tidy !== value) onChange(tidy)
        }}
      />
      <ul id={listId} ref={listRef} role="listbox" className="time-list" hidden={!visible} aria-label="Horas">
        {visible &&
          shown.map((slot, i) => (
            <li
              key={slot}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={slot === value ? 'current' : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(slot)}
            >
              {slot}
            </li>
          ))}
      </ul>
    </div>
  )
}
