import { FunctionRegion, FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js'
import type { BookingRefusal, BookingRequest, ConfirmState } from '../../../supabase/functions/_shared/booking'
import { refusalMessage, type PublicConsultType, type PublicSlot } from './model'

/** The public booking page (INU-98), without login: only server functions, never a table. */
export interface BookingRepository {
  types(slug: string): Promise<PublicConsultType[]>
  slots(slug: string, consultTypeId: string, from: string, to: string): Promise<PublicSlot[]>
  /** Stores the request and sends the confirmation email. */
  request(request: BookingRequest): Promise<void>
  confirm(token: string): Promise<ConfirmState>
}

/** A message for the person on the page; the technical detail stays in the console. */
export class BookingError extends Error {
  constructor(readonly code: BookingRefusal) {
    super(refusalMessage(code))
  }
}

// The function runs in the EU, like the data (CLAUDE.md rule 12).
const REGION = FunctionRegion.EuWest1

export function supabaseBookingRepository(db: SupabaseClient): BookingRepository {
  async function call<T>(body: Record<string, unknown>): Promise<T> {
    const { data, error } = await db.functions.invoke('public-booking', { body, region: REGION })
    if (!error) return data as T
    let code: BookingRefusal | undefined
    if (error instanceof FunctionsHttpError)
      code = await (error.context as Response)
        .json()
        .then((b: { code?: BookingRefusal }) => b.code)
        .catch(() => undefined)
    console.error('public booking', body.action, code)
    throw new BookingError(code ?? 'failed')
  }

  return {
    async types(slug) {
      const { types } = await call<{ types: PublicConsultType[] }>({ action: 'page', slug })
      // Supabase may send numeric columns as text.
      return types.map((t) => ({ ...t, price_eur: t.price_eur === null ? null : Number(t.price_eur) }))
    },

    async slots(slug, consultTypeId, from, to) {
      const { data, error } = await db.rpc('public_free_slots', {
        p_booking_slug: slug,
        p_consult_type_id: consultTypeId,
        p_from: from,
        p_to: to,
      })
      if (error) {
        console.error('public free slots', error.code)
        throw new BookingError('failed')
      }
      return (data ?? []) as PublicSlot[]
    },

    async request(request) {
      await call({ action: 'request', ...request })
    },

    async confirm(token) {
      return (await call<{ state: ConfirmState }>({ action: 'confirm', token })).state
    },
  }
}
