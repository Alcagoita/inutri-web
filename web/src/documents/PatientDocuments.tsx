import { useCallback, useEffect, useState } from 'react'
import { browserFiles, FileButtons, message, UploadForm, type FileActions } from './DocumentParts'
import { dateLabel, forPatient, groupByCategory, type LibraryDocument } from './model'
import type { DocumentRepository } from './repository'

/**
 * A patient's Documents tab (INU-12): the library with a box to give or take back each document, grouped by category
 * (support documents, recipes, tools: INU-74), hers first in each group. A document given
 * to her shows in the app; with or without the app, the professional downloads or prints it to hand it over.
 */
export function PatientDocuments({
  patient,
  repository,
  files = browserFiles,
}: {
  patient: { id: string; name: string; status: string }
  repository: DocumentRepository
  files?: FileActions
}) {
  const [docs, setDocs] = useState<LibraryDocument[] | null>(null)
  const [given, setGiven] = useState<Set<string>>(new Set())
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const first = patient.name.trim().split(/\s+/)[0]
  const noApp = patient.status === 'no_app'

  const load = useCallback(async () => {
    try {
      const [library, mine] = await Promise.all([repository.list(), repository.given(patient.id)])
      setGiven(mine)
      setDocs(forPatient(library, mine))
    } catch (e) {
      setNotice({ text: message(e), error: true })
    }
  }, [repository, patient.id])

  useEffect(() => {
    void load()
  }, [load])

  async function toggle(doc: LibraryDocument, on: boolean) {
    setBusy(doc.id)
    setNotice(null)
    try {
      await repository.give(patient.id, doc.id, on)
      const next = new Set(given)
      if (on) next.add(doc.id)
      else next.delete(doc.id)
      setGiven(next)
      setNotice({
        text: on
          ? `"${doc.name}" foi dado a ${first}.${noApp ? '' : ' Aparece-lhe na app.'}`
          : `"${doc.name}" foi retirado a ${first}.${noApp ? '' : ' Deixa de lhe aparecer na app.'}`,
      })
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      setBusy(null)
    }
  }

  if (!docs)
    return notice ? (
      <p className="foods-notice error" role="alert">
        {notice.text}
      </p>
    ) : (
      <p className="muted">A carregar…</p>
    )

  const count = docs.filter((d) => given.has(d.id)).length

  return (
    <section className="card" aria-labelledby="docs-title">
      <div className="doc-head">
        <div>
          <h2 id="docs-title">Documentos e ferramentas</h2>
          <p className="muted small">
            {count === 0 ? `Ainda sem documentos dados a ${first}.` : `${count} ${count === 1 ? 'documento dado' : 'documentos dados'} a ${first}.`}{' '}
            {noApp
              ? `${first} não usa a app: descarregue ou imprima os documentos para lhos entregar.`
              : 'Os documentos marcados aparecem-lhe na app.'}{' '}
            <a href="#/documentos">Abrir a biblioteca</a>
          </p>
        </div>
        {!adding && (
          <button type="button" className="button" onClick={() => setAdding(true)}>
            Carregar documento para {first}
          </button>
        )}
      </div>

      {notice && (
        <p className={`foods-notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      {adding && (
        <UploadForm
          title={`Carregar documento para ${first}`}
          submitLabel={`Carregar e dar a ${first}`}
          onCancel={() => setAdding(false)}
          onUpload={async (file, name, category) => {
            setNotice(null)
            try {
              await repository.upload(file, name, category, patient.id)
              setAdding(false)
              await load()
              setNotice({ text: `"${name.trim()}" entrou na biblioteca e foi dado a ${first}.` })
            } catch (e) {
              setNotice({ text: message(e), error: true })
            }
          }}
        />
      )}

      {docs.length === 0 ? (
        <p className="muted">A biblioteca ainda está vazia. O documento que carregar aqui entra na biblioteca.</p>
      ) : (
        groupByCategory(docs).map((group) => (
          <div key={group.category} className="doc-group">
            <h3 id={`docs-${group.category}`}>{group.title}</h3>
            <ul className="doc-list" aria-labelledby={`docs-${group.category}`}>
              {group.docs.map((d) => (
                <li key={d.id} className={given.has(d.id) ? 'given' : undefined}>
                  <label className="check doc-main">
                    <input
                      type="checkbox"
                      checked={given.has(d.id)}
                      disabled={busy !== null}
                      onChange={(e) => void toggle(d, e.target.checked)}
                    />
                    <span>
                      <span className="doc-name">{d.name}</span>
                      <span className="muted small"> · {dateLabel(d)}</span>
                    </span>
                  </label>
                  <div className="doc-actions">
                    <FileButtons doc={d} repository={repository} files={files} onError={(text) => setNotice({ text, error: true })} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  )
}
