import { useCallback, useEffect, useState } from 'react'
import { PatientsError } from '../patients/repository'
import type { DataRequestsRepository } from './repository'
import { KIND_HELP, KIND_LABEL, requestLine, sortRequests, type DataRequest } from './requests'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

/** One request with "Marcar como tratado" while it is open. Used on the patient's page and in the reports. */
export function DataRequestItem({
  request,
  today,
  busy,
  onHandle,
}: {
  request: DataRequest
  today: string
  busy: boolean
  onHandle: () => void
}) {
  return (
    <li className="data-request">
      <div>
        <strong>{KIND_LABEL[request.kind]}</strong>
        <span className="muted small"> · {requestLine(request, today)}</span>
        {!request.handled_at && <p className="small">{KIND_HELP[request.kind]}</p>}
      </div>
      {!request.handled_at && (
        <button type="button" className="button secondary" onClick={onHandle} disabled={busy}>
          Marcar como tratado
        </button>
      )}
    </li>
  )
}

/**
 * The patient's requests from the app (INU-22), on her page. Shows nothing while she has none, so it never gets in the
 * way of the rest of the page.
 */
export function DataRequestsPanel({
  patientId,
  repository,
  today,
}: {
  patientId: string
  repository: DataRequestsRepository
  today: string
}) {
  const [requests, setRequests] = useState<DataRequest[]>([])
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setRequests(await repository.list(patientId))
    } catch (e) {
      setNotice({ text: message(e), error: true })
    }
  }, [repository, patientId])

  useEffect(() => {
    void load()
  }, [load])

  async function handle(id: string) {
    setBusy(true)
    setNotice(null)
    try {
      await repository.markHandled(id)
      await load()
      setNotice({ text: 'Pedido marcado como tratado.' })
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      setBusy(false)
    }
  }

  if (!requests.length && !notice) return null
  return (
    <section className="card data-requests" aria-labelledby="data-requests-title">
      <h2 id="data-requests-title">Pedidos sobre os dados</h2>
      {notice && (
        <p className={`foods-notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}
      <ul className="data-request-list">
        {sortRequests(requests).map((r) => (
          <DataRequestItem key={r.id} request={r} today={today} busy={busy} onHandle={() => void handle(r.id)} />
        ))}
      </ul>
    </section>
  )
}
