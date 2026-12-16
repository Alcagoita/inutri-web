import { useCallback, useEffect, useMemo, useState } from 'react'
import { feedbackWeek, patientHref } from '../patients/summary'
import { PatientsError } from '../patients/repository'
import {
  FILTERS,
  REPLY_MAX,
  STATE_LABEL,
  TYPE_LABEL,
  answerLines,
  checkReply,
  filterItems,
  formatValue,
  kindLabel,
  lastRecord,
  lastRecordLabel,
  measurementGroups,
  newCount,
  openQuestion,
  readCorrection,
  reportItems,
  weekRange,
  whenLabel,
  type FeedbackRow,
  type ReportItem,
  type ReportType,
} from './model'
import type { ReportsData, ReportsRepository } from './repository'
import { DataRequestItem } from '../privacy/DataRequestsPanel'
import { lisbonToday } from '../patients/model'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

const firstName = (name: string) => name.trim().split(/\s+/)[0]

function FeedbackDetail({
  item,
  feedback,
  data,
  repository,
  onDone,
  onError,
}: {
  item: ReportItem
  feedback: FeedbackRow
  data: ReportsData
  repository: ReportsRepository
  onDone: (text: string) => Promise<void>
  onError: (text: string) => void
}) {
  const [text, setText] = useState(feedback.reply ?? '')
  const [editing, setEditing] = useState(!feedback.reply)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const name = firstName(item.patient.name)
  const lines = answerLines(feedback.answers, data.states)
  const question = openQuestion(feedback.answers)

  async function send() {
    const problem = checkReply(text)
    setError(problem)
    if (problem) return
    setBusy(true)
    try {
      await repository.reply(feedback.id, text)
      setEditing(false)
      await onDone(`Resposta enviada. ${name} vê-a na app.`)
    } catch (e) {
      onError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card report-detail" aria-labelledby="report-title">
      <div>
        <h2 id="report-title">
          Feedback de {name} · semana {feedbackWeek(feedback.week_start, item.patient.first_consult_date)}
        </h2>
        <span className="muted small">
          {weekRange(feedback.week_start, feedback.week_end)} · grupo {feedback.on_glp1 ? 'com' : 'sem'} GLP-1
        </span>
      </div>
      {question && (
        <div className="report-question">
          <span className="small">Pergunta aberta de {name}</span>
          <p>«{question}»</p>
        </div>
      )}
      <ul className="answers" aria-label="Respostas">
        {lines.map((l) => (
          <li key={l.key}>
            <span>{l.label}</span>
            <span className={l.state ? `state state-${l.state}` : 'answer-value'}>
              {l.state ? `${STATE_LABEL[l.state]} · ${l.value}` : l.value}
            </span>
          </li>
        ))}
      </ul>
      <a href={patientHref(item.patient.id)}>Abrir a página de {name}</a>
      {editing ? (
        <div className="field">
          <label htmlFor="reply">Resposta curta para {name} (aparece na app; não é um chat)</label>
          <textarea id="reply" rows={3} maxLength={REPLY_MAX} value={text} onChange={(e) => setText(e.target.value)} />
          {error && <span className="field-error">{error}</span>}
          <div className="form-actions">
            <button type="button" className="button" onClick={() => void send()} disabled={busy}>
              Enviar resposta
            </button>
            {feedback.reply && (
              <button type="button" className="button secondary" onClick={() => setEditing(false)} disabled={busy}>
                Cancelar
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="report-reply">
          <span className="small">A sua resposta (aparece na app)</span>
          <p>{feedback.reply}</p>
          <div>
            <button type="button" className="link" onClick={() => setEditing(true)}>
              Mudar a resposta
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function MeasurementDetail({
  item,
  data,
  repository,
  onDone,
  onError,
}: {
  item: ReportItem
  data: ReportsData
  repository: ReportsRepository
  onDone: (text: string) => Promise<void>
  onError: (text: string) => void
}) {
  const group = measurementGroups(data.measurements).find((g) => g.key === item.ref)
  const [correcting, setCorrecting] = useState<{ id: string; text: string; error?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  if (!group) return null
  const name = firstName(item.patient.name)

  async function run(work: () => Promise<void>, done: string) {
    setBusy(true)
    try {
      await work()
      setCorrecting(null)
      await onDone(done)
    } catch (e) {
      onError(message(e))
    } finally {
      setBusy(false)
    }
  }

  const pending = group.items.filter((m) => m.status === 'pending')
  return (
    <section className="card report-detail" aria-labelledby="report-title">
      <div>
        <h2 id="report-title">Medição de {item.patient.name}</h2>
        <span className="muted small">Registada por {name} na app · {whenLabel(item.at, new Date()).toLowerCase()}</span>
      </div>
      <table className="report-table">
        <thead>
          <tr>
            <th scope="col">Medida</th>
            <th scope="col">Agora</th>
            <th scope="col">Último registo</th>
            <th scope="col">
              <span className="visually-hidden">Ações</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {group.items.map((m) => (
            <tr key={m.id}>
              <td>{kindLabel(m.kind)}</td>
              <td>
                {correcting?.id === m.id ? (
                  <span className="correct">
                    <input
                      aria-label={`Valor certo de ${kindLabel(m.kind).toLowerCase()}`}
                      inputMode="decimal"
                      value={correcting.text}
                      onChange={(e) => setCorrecting({ ...correcting, text: e.target.value, error: undefined })}
                    />
                    {m.unit === 'percent' ? '%' : m.unit}
                  </span>
                ) : (
                  formatValue(m.value, m.unit)
                )}
                {correcting?.id === m.id && correcting.error && <span className="field-error">{correcting.error}</span>}
              </td>
              <td className="muted">{lastRecordLabel(lastRecord(m, data.measurements))}</td>
              <td>
                {m.status === 'confirmed' ? (
                  <span className="muted small">Confirmada</span>
                ) : correcting?.id === m.id ? (
                  <span className="note-actions">
                    <button
                      type="button"
                      className="link"
                      disabled={busy}
                      onClick={() => {
                        const value = readCorrection(correcting.text, m.unit)
                        if (value === null) setCorrecting({ ...correcting, error: 'Um número maior que 0, com uma casa decimal.' })
                        else void run(() => repository.correct(m.id, value), 'Valor corrigido e confirmado.')
                      }}
                    >
                      Guardar
                    </button>
                    <button type="button" className="link" onClick={() => setCorrecting(null)}>
                      Cancelar
                    </button>
                  </span>
                ) : (
                  <span className="note-actions">
                    <button
                      type="button"
                      className="link"
                      disabled={busy}
                      aria-label={`Confirmar ${kindLabel(m.kind).toLowerCase()}`}
                      onClick={() => void run(() => repository.confirm(m.id), 'Valor confirmado.')}
                    >
                      Confirmar
                    </button>
                    <button
                      type="button"
                      className="link"
                      aria-label={`Corrigir o valor de ${kindLabel(m.kind).toLowerCase()}`}
                      onClick={() => setCorrecting({ id: m.id, text: String(m.value).replace('.', ',') })}
                    >
                      Corrigir valor
                    </button>
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="form-actions">
        {pending.length > 1 && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                for (const m of pending) await repository.confirm(m.id)
              }, 'Medições confirmadas.')
            }
          >
            Confirmar tudo
          </button>
        )}
        <a href={patientHref(item.patient.id)}>Abrir a página de {name}</a>
      </div>
      <p className="muted small">Depois de confirmadas, entram no gráfico de evolução da paciente.</p>
    </section>
  )
}

function ProductDetail({ item, data }: { item: ReportItem; data: ReportsData }) {
  const scan = data.scans.find((s) => s.id === item.ref)
  if (!scan) return null
  return (
    <section className="card report-detail" aria-labelledby="report-title">
      <div>
        <h2 id="report-title">Produto por ligar</h2>
        <span className="muted small">
          Lido por {firstName(item.patient.name)} no guia de compras · {whenLabel(item.at, new Date()).toLowerCase()}
        </span>
      </div>
      <p>
        Código de barras <strong>{scan.barcode}</strong>. A app ainda não conhece este produto. Depois de o ligar a um alimento da
        base, passa a ser reconhecido para todas as pacientes. Na base de alimentos, procure o alimento e anote este código.
      </p>
      <a className="button" href="#/alimentos">
        Ligar a um alimento
      </a>
    </section>
  )
}

function RequestDetail({
  item,
  data,
  repository,
  onDone,
  onError,
}: {
  item: ReportItem
  data: ReportsData
  repository: ReportsRepository
  onDone: (text: string) => Promise<void>
  onError: (text: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const request = data.requests.find((r) => r.id === item.ref)
  if (!request) return null
  const name = firstName(item.patient.name)

  async function handle() {
    setBusy(true)
    try {
      await repository.markRequestHandled(item.ref)
      await onDone('Pedido marcado como tratado.')
    } catch (e) {
      onError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card report-detail" aria-labelledby="report-title">
      <div>
        <h2 id="report-title">Pedido de dados de {item.patient.name}</h2>
        <span className="muted small">Enviado por {name} na app · {whenLabel(item.at, new Date()).toLowerCase()}</span>
      </div>
      <ul className="data-request-list">
        <DataRequestItem request={request} today={lisbonToday()} busy={busy} onHandle={() => void handle()} />
      </ul>
      <a href={patientHref(item.patient.id)}>Abrir a página de {name}</a>
    </section>
  )
}

/**
 * The reports page (INU-14): weekly feedback, measurements, open questions, unknown products and data requests (INU-22) from the app.
 * The professional confirms or corrects measurements and writes one short reply per feedback (not a chat).
 */
export function ReportsPage({ repository, onCount }: { repository: ReportsRepository | null; onCount?: (n: number) => void }) {
  const [data, setData] = useState<ReportsData | null>(null)
  const [type, setType] = useState<ReportType | 'all'>('all')
  const [patientId, setPatientId] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)

  const load = useCallback(async () => {
    if (!repository) return
    try {
      const d = await repository.load()
      setData(d)
      onCount?.(newCount(reportItems(d.patients, d.feedback, d.measurements, d.scans, d.states, d.requests)))
    } catch (e) {
      setNotice({ text: message(e), error: true })
    }
  }, [repository, onCount])

  useEffect(() => {
    void load()
  }, [load])

  const items = useMemo(() => (data ? reportItems(data.patients, data.feedback, data.measurements, data.scans, data.states, data.requests) : []), [data])
  const shown = filterItems(items, type, patientId)
  const selected = items.find((i) => i.key === open) ?? null

  async function select(item: ReportItem) {
    setOpen(item.key)
    setNotice(null)
    if ((item.type === 'feedback' || item.type === 'question') && item.isNew && repository) {
      try {
        await repository.markRead(item.ref)
        await load()
      } catch (e) {
        setNotice({ text: message(e), error: true })
      }
    }
  }

  const done = async (text: string) => {
    await load()
    setNotice({ text })
  }
  const failed = (text: string) => setNotice({ text, error: true })

  if (!repository)
    return (
      <main className="foods">
        <p className="foods-notice error">Os reports não estão disponíveis sem ligação ao servidor.</p>
      </main>
    )

  return (
    <main className="foods">
      <div className="foods-head">
        <div>
          <h1>Relatórios da app</h1>
          <p className="muted">
            Tudo o que as pacientes preenchem na app chega aqui: feedback semanal, medições, perguntas e produtos que a app ainda não
            conhece.
          </p>
        </div>
      </div>

      <div className="foods-filters">
        <div className="chips" role="group" aria-label="Filtrar por tipo">
          {FILTERS.map((f) => (
            <button key={f.type} type="button" className="chip" aria-pressed={type === f.type} onClick={() => setType(f.type)}>
              {f.label}
              {f.type === 'all' ? ` (${items.length})` : ''}
            </button>
          ))}
        </div>
        <label htmlFor="report-patient" className="small">
          Paciente
        </label>
        <select id="report-patient" value={patientId} onChange={(e) => setPatientId(e.target.value)}>
          <option value="">Todas</option>
          {(data?.patients ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {notice && (
        <p className={`foods-notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      {!data ? (
        !notice && <p className="muted">A carregar…</p>
      ) : (
        <div className="reports">
          <section className="card report-list" aria-label="Lista de reports">
            {shown.length === 0 ? (
              <p className="muted">{items.length === 0 ? 'Ainda não chegou nada da app.' : 'Nenhum report com estes filtros.'}</p>
            ) : (
              <ul>
                {shown.map((i) => (
                  <li key={i.key}>
                    <button type="button" className="report-row" aria-current={i.key === open ? 'true' : undefined} onClick={() => void select(i)}>
                      <span className={`dot${i.isNew ? ' new' : ''}`} aria-hidden="true" />
                      <span className="report-body">
                        <span className="report-who">
                          <strong>{i.patient.name}</strong>
                          <span className={`type type-${i.type}`}>{TYPE_LABEL[i.type]}</span>
                          {i.isNew && <span className="small">· novo</span>}
                        </span>
                        <span className="small">{i.summary}</span>
                      </span>
                      <span className="muted small report-when">{whenLabel(i.at, new Date())}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <aside className="report-side">
            {!selected ? (
              <div className="card">
                <p className="muted">Escolha um report da lista para o ver.</p>
              </div>
            ) : selected.type === 'measurement' ? (
              <MeasurementDetail key={selected.key} item={selected} data={data} repository={repository} onDone={done} onError={failed} />
            ) : selected.type === 'product' ? (
              <ProductDetail key={selected.key} item={selected} data={data} />
            ) : selected.type === 'data_request' ? (
              <RequestDetail key={selected.key} item={selected} data={data} repository={repository} onDone={done} onError={failed} />
            ) : (
              <FeedbackDetail
                key={selected.key}
                item={selected}
                feedback={data.feedback.find((f) => f.id === selected.ref)!}
                data={data}
                repository={repository}
                onDone={done}
                onError={failed}
              />
            )}
          </aside>
        </div>
      )}
    </main>
  )
}

/** Keeps the number of new reports in the menu up to date, without showing anything. */
export function NewReportsCounter({ repository, hash, onCount }: { repository: ReportsRepository | null; hash: string; onCount: (n: number) => void }) {
  useEffect(() => {
    if (!repository || hash === '#/reports') return
    let live = true
    repository
      .load()
      .then((d) => live && onCount(newCount(reportItems(d.patients, d.feedback, d.measurements, d.scans, d.states, d.requests))))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [repository, hash, onCount])
  return null
}
