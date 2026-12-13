// The public booking page (INU-98, decided in INU-93): pure rules, testable without a server. Made-up data only in tests.
// Warm voice: this page is for people who may not be patients yet. It shows times only, never names.
import { addDays, lisbonInstant, lisbonParts, type LocationKind } from '../agenda/model'
import type { BookingRefusal, ConfirmState } from '../../../supabase/functions/_shared/booking'

export interface PublicConsultType {
  id: string
  name: string
  duration_minutes: number
  /** Informative only: no payments. */
  price_eur: number | null
}

export interface PublicSlot {
  starts_at: string
  ends_at: string
  location_id: string
  location_kind: LocationKind
  location_name: string
}

/** The days shown at a time, and how far ahead the page goes (the database answers up to 93 days at once). */
export const WINDOW_DAYS = 14
export const LAST_WINDOW = 5

/** `#/marcar/<slug>` and `#/marcar/<slug>/confirmar/<token>`; null for any other address. */
export function readBookingRoute(hash: string): { slug: string; token: string | null } | null {
  const match = /^#\/marcar(?:\/([^/]*))?(?:\/confirmar\/([^/]*))?\/?$/.exec(hash)
  return match ? { slug: match[1] ?? '', token: match[2] ?? null } : null
}

/** The instants of a window of days, counted from today: the first one starts now. */
export function windowRange(index: number, now: Date): { from: string; to: string } {
  const first = addDays(lisbonParts(now).date, index * WINDOW_DAYS)
  return {
    from: index === 0 ? now.toISOString() : lisbonInstant(first, '00:00'),
    to: lisbonInstant(addDays(first, WINDOW_DAYS), '00:00'),
  }
}

/** The places with free times, once each, by name. */
export function slotLocations(slots: PublicSlot[]): { id: string; label: string }[] {
  const places = new Map(slots.map((s) => [s.location_id, placeLabel(s)]))
  return [...places].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, 'pt'))
}

export function placeLabel(slot: Pick<PublicSlot, 'location_kind' | 'location_name'>): string {
  return slot.location_kind === 'online' ? 'Online' : slot.location_name
}

/** Free times by Lisbon day, earliest first. */
export function slotsByDay(slots: PublicSlot[]): { date: string; slots: PublicSlot[] }[] {
  const days = new Map<string, PublicSlot[]>()
  for (const s of [...slots].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))) {
    const { date } = lisbonParts(s.starts_at)
    days.set(date, [...(days.get(date) ?? []), s])
  }
  return [...days].map(([date, list]) => ({ date, slots: list }))
}

const REFUSAL: Partial<Record<BookingRefusal, string>> = {
  no_page: 'Não encontrámos esta página de marcações. Confirma o endereço com a tua nutricionista.',
  too_many: 'Já recebemos vários pedidos hoje. Tenta outra vez amanhã.',
  taken: 'Essa hora acabou de ser ocupada. Escolhe outra, por favor.',
  send_failed: 'Não conseguimos enviar o email de confirmação. Vê se o email está certo e tenta outra vez.',
  not_configured: 'As marcações ainda não estão disponíveis nesta página.',
}

export function refusalMessage(code: string | undefined): string {
  return REFUSAL[code as BookingRefusal] ?? 'Não foi possível concluir. Tenta outra vez daqui a pouco.'
}

export const CONFIRM_MESSAGE: Record<ConfirmState, { title: string; text: string }> = {
  confirmed: {
    title: 'O teu pedido foi enviado.',
    text: 'A hora fica reservada enquanto a nutricionista vê o teu pedido. Recebes a resposta por email.',
  },
  already: {
    title: 'Este pedido já está confirmado.',
    text: 'Não precisas de fazer mais nada: recebes a resposta da nutricionista por email.',
  },
  taken: {
    title: 'Essa hora já não está livre.',
    text: 'Entretanto foi ocupada. Escolhe outra hora, por favor.',
  },
  invalid: {
    title: 'Este link já não é válido.',
    text: 'O link funciona durante 24 horas. Podes fazer um novo pedido.',
  },
}
