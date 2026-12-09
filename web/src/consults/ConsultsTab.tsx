import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { AppStatus } from '../patients/model'
import { shortDate } from '../patients/model'
import { PatientsError } from '../patients/repository'
import { PrivateBadge } from '../clinical/ClinicalRecordTab'
import {
  REVIEWS,
  REVIEW_LABEL,
  consultHistory,
  consultLabel,
  emptyDraft,
  goalsToReview,
  planConsult,
  validateNote,
  type ConsultDraft,
  type ConsultErrors,
  type ConsultGoal,
  type ConsultNote,
  type GoalReview,
} from './model'
import type { ConsultRepository } from './repository'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

/** Next to the goals: the patient reads them in the app; notes are private. */
function SeenInAppBadge({ status }: { status: AppStatus }) {
  return (
    <span className="seen-badge">
      {status === 'no_app' ? 'A paciente vê estes objetivos na app, quando a tiver' : 'A paciente vê estes objetivos na app'}
    </span>
  )
}

function ReviewPill({ review }: { review: GoalReview }) {
  return <span className={`pill pill-review-${review}`}>{REVIEW_LABEL[review]}</span>
}

/** One consult note: shown, or edited in place. */
function Note({
  note,
  today,
  repository,
  onChanged,
  onError,
}: {
  note: ConsultNote
  today: string
  repository: ConsultRepository
  onChanged: (text: string) => Promise<void>
  onError: (text: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [date, setDate] = useState(note.consult_date)
  const [text, setText] = useState(note.text)
  const [errors, setErrors] = useState<Partial<Record<'date' | 'text', string>>>({})
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [busy, setBusy] = useState(false)
  const day = shortDate(note.consult_date, true)

  async function run(work: () => Promise<void>, done: string) {
    setBusy(true)
    try {
      await work()
      setEditing(false)
      setConfirmRemove(false)
      await onChanged(done)
    } catch (e) {
      onError(message(e))
    } finally {
      setBusy(false)
    }
  }

  if (!editing)
    return (
      <li>
        <span className="note-text">{note.text}</span>
        <span className="note-actions">
          <button
            type="button"
            className="link"
            aria-label={`Editar a nota de ${day}`}
            onClick={() => {
              setDate(note.consult_date)
              setText(note.text)
              setErrors({})
              setEditing(true)
            }}
          >
            Editar
          </button>
          {confirmRemove ? (
            <>
              <button type="button" className="link" disabled={busy} onClick={() => void run(() => repository.removeNote(note.id), 'Nota apagada.')}>
                Apagar mesmo
              </button>
              <button type="button" className="link" onClick={() => setConfirmRemove(false)}>
                Cancelar
              </button>
            </>
          ) : (
            <button type="button" className="link" aria-label={`Apagar a nota de ${day}`} onClick={() => setConfirmRemove(true)}>
              Apagar
            </button>
          )}
        </span>
      </li>
    )

  return (
    <li>
      <form
        className="note-form"
        noValidate
        aria-label={`Editar a nota de ${day}`}
        onSubmit={(e) => {
          e.preventDefault()
          const found = validateNote(date, text, today)
          setErrors(found)
          if (Object.keys(found).length === 0) void run(() => repository.updateNote(note.id, date, text), 'Nota guardada.')
        }}
      >
        <div className="field">
          <label htmlFor={`nd-${note.id}`}>Consulta de</label>
          <input id={`nd-${note.id}`} type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
          {errors.date && <span className="field-error">{errors.date}</span>}
        </div>
        <div className="field">
          <label htmlFor={`nt-${note.id}`}>Notas</label>
          <textarea id={`nt-${note.id}`} rows={4} value={text} onChange={(e) => setText(e.target.value)} />
          {errors.text && <span className="field-error">{errors.text}</span>}
        </div>
        <div className="form-actions">
          <button type="submit" className="button" disabled={busy}>
            Guardar nota
          </button>
          <button type="button" className="button secondary" onClick={() => setEditing(false)} disabled={busy}>
            Cancelar
          </button>
        </div>
      </form>
    </li>
  )
}

/** Reviewing one earlier goal: the three states (or not yet), and keeping it for the new consult. */
function ReviewGoal({
  goal,
  choice,
  onChange,
}: {
  goal: ConsultGoal
  choice: { review: GoalReview | null; keep: boolean }
  onChange: (choice: { review: GoalReview | null; keep: boolean }) => void
}) {
  const name = `review-${goal.id}`
  return (
    <li>
      <fieldset className="goal-review">
        <legend>
          {goal.text} <span className="muted small">· objetivo de {shortDate(goal.consult_date, true)}</span>
        </legend>
        <div className="review-options">
          {REVIEWS.map((r) => (
            <label key={r} className={`review-option review-${r}`}>
              <input type="radio" name={name} checked={choice.review === r} onChange={() => onChange({ ...choice, review: r })} />
              {REVIEW_LABEL[r]}
            </label>
          ))}
          <label className="review-option">
            <input type="radio" name={name} checked={choice.review === null} onChange={() => onChange({ review: null, keep: false })} />
            Por rever
          </label>
        </div>
        <label className="keep-goal">
          <input
            type="checkbox"
            checked={choice.keep}
            disabled={choice.review === null}
            onChange={(e) => onChange({ ...choice, keep: e.target.checked })}
          />
          Manter como objetivo desta consulta
        </label>
      </fieldset>
    </li>
  )
}

/**
 * The "Consultas" tab (INU-91): a new consult with private notes, the goals set and the review of earlier goals, and
 * the history of consults, newest first. Works for every app status, "Sem app" included.
 */
export function ConsultsTab({
  patient,
  repository,
  today,
}: {
  patient: { id: string; name: string; status: AppStatus; first_consult_date: string }
  repository: ConsultRepository
  today: string
}) {
  const [loaded, setLoaded] = useState<{ notes: ConsultNote[]; goals: ConsultGoal[] } | null>(null)
  const [draft, setDraft] = useState<ConsultDraft>(() => emptyDraft(today))
  const [errors, setErrors] = useState<ConsultErrors>({})
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setLoaded(await repository.load(patient.id))
    } catch (e) {
      setNotice({ text: message(e), error: true })
    }
  }, [repository, patient.id])

  useEffect(() => {
    void load()
  }, [load])

  async function onSave(event: FormEvent) {
    event.preventDefault()
    if (!loaded) return
    const result = planConsult(draft, loaded.goals, today)
    if ('errors' in result) {
      setErrors(result.errors)
      return
    }
    setErrors({})
    setBusy(true)
    setNotice(null)
    try {
      await repository.saveConsult(patient.id, result.plan)
      setDraft(emptyDraft(today))
      await load()
      setNotice({ text: 'Consulta guardada.' })
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      setBusy(false)
    }
  }

  if (!loaded)
    return notice ? (
      <p className="foods-notice error" role="alert">
        {notice.text}
      </p>
    ) : (
      <p className="muted">A carregar…</p>
    )

  const toReview = goalsToReview(loaded.goals, draft.date)
  const history = consultHistory(loaded.notes, loaded.goals)
  const setGoal = (i: number, text: string) => setDraft({ ...draft, goals: draft.goals.map((g, j) => (j === i ? text : g)) })

  return (
    <div className="clinical consults-tab">
      <div className="clinical-head">
        <h2>Consultas · {patient.name}</h2>
      </div>

      {notice && (
        <p className={`foods-notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      <div className="clinical-grid">
        <form className="card note-form" onSubmit={onSave} noValidate aria-label="Nova consulta">
          <h3>Nova consulta</h3>
          <div className="field">
            <label htmlFor="consult-date">Data da consulta</label>
            <input
              id="consult-date"
              type="date"
              max={today}
              value={draft.date}
              onChange={(e) => setDraft({ ...draft, date: e.target.value })}
              aria-invalid={errors.date ? true : undefined}
            />
            {errors.date && <span className="field-error">{errors.date}</span>}
          </div>

          {toReview.length > 0 && (
            <section aria-labelledby="consult-review">
              <h4 id="consult-review">Rever os objetivos anteriores</h4>
              <ul className="goals-review">
                {toReview.map((g) => (
                  <ReviewGoal
                    key={g.id}
                    goal={g}
                    choice={draft.reviews[g.id] ?? { review: null, keep: false }}
                    onChange={(choice) => setDraft({ ...draft, reviews: { ...draft.reviews, [g.id]: choice } })}
                  />
                ))}
              </ul>
            </section>
          )}

          <div className="field">
            <div className="consult-label-row">
              <label htmlFor="consult-notes">Notas da consulta</label>
              <PrivateBadge />
            </div>
            <textarea
              id="consult-notes"
              rows={5}
              placeholder="Avaliação, o que foi combinado, próximos passos"
              value={draft.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            />
          </div>

          <section aria-labelledby="consult-goals">
            <div className="consult-label-row">
              <h4 id="consult-goals">Objetivos</h4>
              <SeenInAppBadge status={patient.status} />
            </div>
            <ol className="goals-input">
              {draft.goals.map((g, i) => (
                <li key={i}>
                  <input aria-label={`Objetivo ${i + 1}`} placeholder="Por exemplo, comer devagar" value={g} onChange={(e) => setGoal(i, e.target.value)} />
                  {draft.goals.length > 1 && (
                    <button
                      type="button"
                      className="link"
                      aria-label={`Retirar o objetivo ${i + 1}`}
                      onClick={() => setDraft({ ...draft, goals: draft.goals.filter((_, j) => j !== i) })}
                    >
                      Retirar
                    </button>
                  )}
                </li>
              ))}
            </ol>
            <div>
              <button type="button" className="button secondary" onClick={() => setDraft({ ...draft, goals: [...draft.goals, ''] })}>
                Acrescentar objetivo
              </button>
            </div>
          </section>

          {errors.form && <span className="field-error">{errors.form}</span>}
          <div>
            <button type="submit" className="button" disabled={busy}>
              Guardar consulta
            </button>
          </div>
        </form>

        <section className="card" aria-labelledby="consult-history">
          <h3 id="consult-history">Histórico</h3>
          {history.length === 0 ? (
            <p className="muted small">Ainda sem consultas registadas.</p>
          ) : (
            <ol className="consult-history" aria-label="Consultas, da mais recente para a mais antiga">
              {history.map((c) => (
                <li key={c.date}>
                  <strong>{consultLabel(c.date, patient.first_consult_date)}</strong>
                  {c.notes.length > 0 && (
                    <div>
                      <span className="muted small">Notas (privadas)</span>
                      <ul className="notes">
                        {c.notes.map((n) => (
                          <Note
                            key={`${n.id}-${n.consult_date}-${n.text.length}`}
                            note={n}
                            today={today}
                            repository={repository}
                            onChanged={async (text) => {
                              await load()
                              setNotice({ text })
                            }}
                            onError={(text) => setNotice({ text, error: true })}
                          />
                        ))}
                      </ul>
                    </div>
                  )}
                  {c.goals.length > 0 && (
                    <div>
                      <span className="muted small">Objetivos</span>
                      <ul className="goals">
                        {c.goals.map((g) => (
                          <li key={g.id}>
                            {g.text}{' '}
                            {g.review && g.reviewed_on ? (
                              <span className="muted small">
                                <ReviewPill review={g.review} /> a {shortDate(g.reviewed_on, true)}
                              </span>
                            ) : (
                              <span className="muted small">· por rever</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {c.reviewed.length > 0 && (
                    <div>
                      <span className="muted small">Revisão dos objetivos anteriores</span>
                      <ul className="goals">
                        {c.reviewed.map((g) => (
                          <li key={g.id}>
                            {g.text} <ReviewPill review={g.review!} />{' '}
                            <span className="muted small">· objetivo de {shortDate(g.consult_date, true)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  )
}
