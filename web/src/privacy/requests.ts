// Data requests from the app (INU-22): a copy of her data, or deleting her account. The patient asks in the app; the
// professional sees them on the patient's page and in the reports, and marks them as handled. Pure rules, tested
// without a server. Made-up data only in tests.
import { lisbonToday, shortDate } from '../patients/model'

export interface DataRequest {
  id: string
  patient_id: string
  kind: 'export' | 'delete'
  created_at: string
  handled_at: string | null
}

export const KIND_LABEL: Record<DataRequest['kind'], string> = {
  export: 'Pedido de cópia dos dados',
  delete: 'Pedido para apagar a conta',
}

/** What the professional does with each kind (sober voice). */
export const KIND_HELP: Record<DataRequest['kind'], string> = {
  export: 'Envie à paciente uma cópia dos dados dela e marque o pedido como tratado.',
  delete: 'Fale com a paciente antes de apagar a conta e os dados. Depois de tratado, marque o pedido como tratado.',
}

const day = (at: string, today: string) => {
  const d = lisbonToday(new Date(at))
  return shortDate(d, d.slice(0, 4) !== today.slice(0, 4))
}

/** "Recebido a 5 dez · por tratar" or "Recebido a 5 dez · tratado a 6 dez". */
export function requestLine(request: DataRequest, today: string): string {
  const received = `Recebido a ${day(request.created_at, today)}`
  return request.handled_at ? `${received} · tratado a ${day(request.handled_at, today)}` : `${received} · por tratar`
}

/** Open requests first, then the newest. */
export function sortRequests(requests: DataRequest[]): DataRequest[] {
  return [...requests].sort((a, b) => {
    if (!a.handled_at !== !b.handled_at) return a.handled_at ? 1 : -1
    return b.created_at.localeCompare(a.created_at)
  })
}

export function openCount(requests: DataRequest[]): number {
  return requests.filter((r) => !r.handled_at).length
}
