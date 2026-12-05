import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { shortDate } from '../patients/model'
import { PatientsError } from '../patients/repository'
import {
  ACCEPT,
  SEX_LABEL,
  TEXT_FIELDS,
  age,
  checkFile,
  nameFromFile,
  noteDefaultDate,
  noteLabel,
  recordToForm,
  sortNotes,
  validateNote,
  validateRecord,
  type ClinicalAttachment,
  type ClinicalNote,
  type ClinicalRecord,
  type RecordErrors,
  type RecordForm,
} from './model'
import type { ClinicalRepository } from './repository'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

function startDownload(url: string) {
  const a = document.createElement('a')
  a.href = url
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** The lock badge: the record never reaches the app. */
export function PrivateBadge() {
  return (
    <span className="private-badge">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
      Privada · nunca aparece na app
    </span>
  )
}

/** One consult note: shown, or edited in place. */
function Note({
  note,
  firstConsult,
  today,
  repository,
  onChanged,
  onError,
}: {
  note: ClinicalNote
  firstConsult: string
  today: string
  repository: ClinicalRepository
  onChanged: (text: string) => Promise<void>
  onError: (text: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [date, setDate] = useState(note.consult_date)
  const [text, setText] = useState(note.text)
  const [errors, setErrors] = useState<Partial<Record<'date' | 'text', string>>>({})
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [busy, setBusy] = useState(false)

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
        <strong>{noteLabel(note, firstConsult)}</strong>
        <span className="note-text">{note.text}</span>
        <span className="note-actions">
          <button
            type="button"
            className="link"
            aria-label={`Editar a nota de ${shortDate(note.consult_date, true)}`}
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
            <button
              type="button"
              className="link"
              aria-label={`Apagar a nota de ${shortDate(note.consult_date, true)}`}
              onClick={() => setConfirmRemove(true)}
            >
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
        aria-label={`Editar a nota de ${shortDate(note.consult_date, true)}`}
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

/**
 * The private clinical record (INU-11): personal and clinical data from the first consult, clinical attachments, and
 * a note per consult. Only the patient's professional sees it; it never reaches the app. Works for every app status.
 */
export function ClinicalRecordTab({
  patient,
  repository,
  today,
  onSaved,
  download = startDownload,
}: {
  patient: { id: string; name: string; first_consult_date: string }
  repository: ClinicalRepository
  today: string
  /** Called after saving the record, so the page header shows a changed name. */
  onSaved?: () => void
  download?: (url: string) => void
}) {
  const [loaded, setLoaded] = useState<{ record: ClinicalRecord | null; notes: ClinicalNote[]; attachments: ClinicalAttachment[] } | null>(null)
  const [form, setForm] = useState<RecordForm | null>(null)
  const [errors, setErrors] = useState<RecordErrors>({})
  const [noteDate, setNoteDate] = useState('')
  const [noteText, setNoteText] = useState('')
  const [noteErrors, setNoteErrors] = useState<Partial<Record<'date' | 'text', string>>>({})
  const [attaching, setAttaching] = useState<{ file: File | null; name: string; error?: string } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(
    async (keepForm = false) => {
      try {
        const data = await repository.load(patient.id)
        setLoaded(data)
        if (!keepForm) setForm(recordToForm(patient.name, data.record))
        setNoteDate(noteDefaultDate(data.notes, patient.first_consult_date, today))
      } catch (e) {
        setNotice({ text: message(e), error: true })
      }
    },
    [repository, patient.id, patient.name, patient.first_consult_date, today],
  )

  useEffect(() => {
    void load()
  }, [load])

  async function act(work: () => Promise<void>, done: string, keepForm = true) {
    setBusy(true)
    setNotice(null)
    try {
      await work()
      await load(keepForm)
      setNotice({ text: done })
      return true
    } catch (e) {
      setNotice({ text: message(e), error: true })
      return false
    } finally {
      setBusy(false)
    }
  }

  async function onSaveRecord(event: FormEvent) {
    event.preventDefault()
    if (!form) return
    const result = validateRecord(form, today)
    if ('errors' in result) {
      setErrors(result.errors)
      setNotice({ text: 'Há campos por corrigir na ficha.', error: true })
      return
    }
    setErrors({})
    if (await act(() => repository.saveRecord(patient.id, result.name, result.record), 'Ficha guardada.', false)) onSaved?.()
  }

  async function onAddNote(event: FormEvent) {
    event.preventDefault()
    const found = validateNote(noteDate, noteText, today)
    setNoteErrors(found)
    if (Object.keys(found).length) return
    if (await act(() => repository.addNote(patient.id, noteDate, noteText), 'Nota guardada.')) setNoteText('')
  }

  async function onAttach(event: FormEvent) {
    event.preventDefault()
    if (!attaching) return
    const problem = checkFile(attaching.file) ?? (attaching.name.trim() ? null : 'Dê um nome ao documento.')
    if (problem) {
      setAttaching({ ...attaching, error: problem })
      return
    }
    if (await act(() => repository.attach(patient.id, attaching.file!, attaching.name), 'Documento anexado.')) setAttaching(null)
  }

  async function onDownload(a: ClinicalAttachment) {
    try {
      download(await repository.link(a))
    } catch (e) {
      setNotice({ text: message(e), error: true })
    }
  }

  if (!loaded || !form)
    return notice ? (
      <p className="foods-notice error" role="alert">
        {notice.text}
      </p>
    ) : (
      <p className="muted">A carregar…</p>
    )

  const field = (key: keyof RecordForm) => ({
    id: `cr-${key}`,
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
    'aria-invalid': errors[key] ? true : undefined,
  })
  const fieldError = (key: keyof RecordForm) => errors[key] && <span className="field-error">{errors[key]}</span>
  const years = age(form.birth_date, today)
  const notes = sortNotes(loaded.notes)

  return (
    <div className="clinical">
      <div className="clinical-head">
        <h2>Ficha clínica · {patient.name}</h2>
        <PrivateBadge />
      </div>
      <p className="muted small">
        Só a nutricionista vê esta ficha. Fica guardada no servidor europeu e nunca é enviada para a app.
      </p>

      {notice && (
        <p className={`foods-notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      <div className="clinical-grid">
        <form className="clinical-record" onSubmit={onSaveRecord} noValidate aria-label="Ficha clínica">
          <section className="card" aria-labelledby="cr-personal">
            <div className="clinical-section-head">
              <h3 id="cr-personal">Dados pessoais</h3>
              <span className="muted small">Primeira consulta · {shortDate(patient.first_consult_date, true)}</span>
            </div>
            <div className="clinical-fields">
              <div className="field">
                <label htmlFor="cr-name">Nome completo</label>
                <input {...field('name')} />
                {fieldError('name')}
              </div>
              <div className="field">
                <label htmlFor="cr-birth_date">Data de nascimento{years !== null && years >= 0 ? ` (${years} anos)` : ''}</label>
                <input type="date" max={today} {...field('birth_date')} />
                {fieldError('birth_date')}
              </div>
              <div className="field">
                <label htmlFor="cr-sex">Género</label>
                <select {...field('sex')}>
                  <option value="">Por definir</option>
                  {(['female', 'male'] as const).map((s) => (
                    <option key={s} value={s}>
                      {SEX_LABEL[s]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="cr-profession">Profissão</label>
                <input {...field('profession')} />
              </div>
              <div className="field">
                <label htmlFor="cr-phone">Telefone</label>
                <input type="tel" {...field('phone')} />
                {fieldError('phone')}
              </div>
              <div className="field">
                <label htmlFor="cr-height_cm">Altura (cm)</label>
                <input inputMode="decimal" {...field('height_cm')} />
                {fieldError('height_cm')}
              </div>
              <div className="field">
                <label htmlFor="cr-doctor">Médico que acompanha</label>
                <input {...field('doctor')} />
              </div>
            </div>
          </section>

          <section className="card" aria-labelledby="cr-clinical">
            <div className="clinical-section-head">
              <h3 id="cr-clinical">Dados clínicos</h3>
              <span className="muted small">Preenchidos na primeira consulta, atualizáveis</span>
            </div>
            <div className="clinical-texts">
              {TEXT_FIELDS.map((f) => (
                <div className="field" key={f.key}>
                  <label htmlFor={`cr-${f.key}`}>{f.label}</label>
                  <textarea rows={f.rows} {...field(f.key)} />
                </div>
              ))}
            </div>
            <div className="form-actions">
              <button type="submit" className="button" disabled={busy}>
                Guardar ficha
              </button>
            </div>
          </section>
        </form>

        <div className="clinical-side">
          <section className="card" aria-labelledby="cr-notes">
            <h3 id="cr-notes">Notas de consulta</h3>
            <form className="note-form" onSubmit={onAddNote} noValidate aria-label="Nova nota de consulta">
              <div className="field">
                <label htmlFor="cr-note-date">Consulta de</label>
                <input id="cr-note-date" type="date" max={today} value={noteDate} onChange={(e) => setNoteDate(e.target.value)} />
                {noteErrors.date && <span className="field-error">{noteErrors.date}</span>}
              </div>
              <div className="field">
                <label htmlFor="cr-note-text">Notas</label>
                <textarea
                  id="cr-note-text"
                  rows={4}
                  placeholder="Avaliação, o que foi combinado, próximos passos"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                />
                {noteErrors.text && <span className="field-error">{noteErrors.text}</span>}
              </div>
              <div>
                <button type="submit" className="button" disabled={busy}>
                  Guardar nota
                </button>
              </div>
            </form>
            {notes.length === 0 ? (
              <p className="muted small">Ainda sem notas. A primeira vem com a data da primeira consulta.</p>
            ) : (
              <ol className="notes" aria-label="Notas, da mais recente para a mais antiga">
                {notes.map((n) => (
                  <Note
                    key={`${n.id}-${n.consult_date}-${n.text.length}`}
                    note={n}
                    firstConsult={patient.first_consult_date}
                    today={today}
                    repository={repository}
                    onChanged={async (text) => {
                      await load(true)
                      setNotice({ text })
                    }}
                    onError={(text) => setNotice({ text, error: true })}
                  />
                ))}
              </ol>
            )}
          </section>

          <section className="card" aria-labelledby="cr-files">
            <h3 id="cr-files">Documentos clínicos</h3>
            {loaded.attachments.length === 0 ? (
              <p className="muted small">Ainda sem documentos anexados (por exemplo, análises).</p>
            ) : (
              <ul className="attachments">
                {loaded.attachments.map((a) => (
                  <li key={a.id}>
                    <span className="doc-name">{a.name}</span>
                    <span className="note-actions">
                      <button type="button" className="link" aria-label={`Descarregar ${a.name}`} onClick={() => void onDownload(a)}>
                        Descarregar
                      </button>
                      {removing === a.id ? (
                        <>
                          <button
                            type="button"
                            className="link"
                            disabled={busy}
                            onClick={async () => {
                              if (await act(() => repository.removeAttachment(a), 'Anexo retirado.')) setRemoving(null)
                            }}
                          >
                            Retirar mesmo
                          </button>
                          <button type="button" className="link" onClick={() => setRemoving(null)}>
                            Cancelar
                          </button>
                        </>
                      ) : (
                        <button type="button" className="link" aria-label={`Retirar ${a.name}`} onClick={() => setRemoving(a.id)}>
                          Retirar
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {attaching ? (
              <form className="note-form" onSubmit={onAttach} noValidate aria-label="Anexar documento clínico">
                <div className="field">
                  <label htmlFor="cr-file">Ficheiro (PDF ou imagem, até 10 MB)</label>
                  <input
                    id="cr-file"
                    type="file"
                    accept={ACCEPT}
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null
                      setAttaching({ file, name: attaching.name || (file ? nameFromFile(file.name) : ''), error: undefined })
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="cr-file-name">Nome</label>
                  <input id="cr-file-name" value={attaching.name} onChange={(e) => setAttaching({ ...attaching, name: e.target.value, error: undefined })} />
                </div>
                {attaching.error && <span className="field-error">{attaching.error}</span>}
                <div className="form-actions">
                  <button type="submit" className="button" disabled={busy}>
                    Anexar
                  </button>
                  <button type="button" className="button secondary" onClick={() => setAttaching(null)} disabled={busy}>
                    Cancelar
                  </button>
                </div>
              </form>
            ) : (
              <div>
                <button type="button" className="button secondary" onClick={() => setAttaching({ file: null, name: '' })}>
                  Anexar documento clínico
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
