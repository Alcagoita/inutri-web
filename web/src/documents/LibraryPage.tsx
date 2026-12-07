import { useCallback, useEffect, useRef, useState } from 'react'
import { browserFiles, CategorySelect, FileButtons, message, UploadForm, type FileActions } from './DocumentParts'
import {
  ACCEPT,
  CATEGORIES,
  CATEGORY_GROUP,
  categoryChanged,
  checkFile,
  checkName,
  countByCategory,
  dateLabel,
  filterByCategory,
  patientsLabel,
  removeWarning,
  sortDocuments,
  type CategoryFilter,
  type DocumentCategory,
  type LibraryDocument,
} from './model'
import type { DocumentRepository } from './repository'

/**
 * The professional's library of support documents (INU-12): each file is uploaded once and given to patients from
 * their page. Renaming or replacing a file changes it for every patient who has it.
 */
export function LibraryPage({ repository, files = browserFiles }: { repository: DocumentRepository | null; files?: FileActions }) {
  const [docs, setDocs] = useState<LibraryDocument[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [renaming, setRenaming] = useState<{ id: string; name: string; error?: string } | null>(null)
  const [removing, setRemoving] = useState<LibraryDocument | null>(null)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState<CategoryFilter>('all')
  const replaceFor = useRef<LibraryDocument | null>(null)
  const replaceInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    if (!repository) return
    try {
      setDocs(sortDocuments(await repository.list()))
    } catch (e) {
      setNotice({ text: message(e), error: true })
    }
  }, [repository])

  useEffect(() => {
    void load()
  }, [load])

  async function act(work: () => Promise<void>, done: string) {
    setBusy(true)
    setNotice(null)
    try {
      await work()
      await load()
      setNotice({ text: done })
      return true
    } catch (e) {
      setNotice({ text: message(e), error: true })
      return false
    } finally {
      setBusy(false)
    }
  }

  async function onReplace(file: File | null) {
    const doc = replaceFor.current
    replaceFor.current = null
    if (replaceInput.current) replaceInput.current.value = ''
    if (!doc || !file) return
    const problem = checkFile(file)
    if (problem) {
      setNotice({ text: problem, error: true })
      return
    }
    await act(
      () => repository!.replace(doc, file),
      doc.patients
        ? `Ficheiro trocado. ${doc.patients === 1 ? 'A paciente que o tem vê' : `As ${doc.patients} pacientes que o têm veem`} a versão nova, marcada como "Atualizado".`
        : 'Ficheiro trocado.',
    )
  }

  async function onRename() {
    if (!renaming) return
    const problem = checkName(renaming.name)
    if (problem) {
      setRenaming({ ...renaming, error: problem })
      return
    }
    if (await act(() => repository!.rename(renaming.id, renaming.name), 'Nome mudado.')) setRenaming(null)
  }

  async function onCategory(doc: LibraryDocument, category: DocumentCategory) {
    if (category === doc.category) return
    await act(() => repository!.setCategory(doc.id, category), categoryChanged(doc, category))
  }

  if (!repository)
    return (
      <main className="foods">
        <p className="foods-notice error">A biblioteca não está disponível sem ligação ao servidor.</p>
      </main>
    )

  const shown = docs ? filterByCategory(docs, filter) : []

  return (
    <main className="foods">
      <div className="foods-head">
        <div>
          <h1>Biblioteca de documentos</h1>
          <p className="muted">
            Documentos de apoio, receitas e ferramentas, carregados uma só vez. Dá-os a cada paciente no separador Documentos da página
            dela. Os ficheiros ficam guardados no servidor europeu.
          </p>
        </div>
        {!adding && (
          <div className="foods-actions">
            <button type="button" className="button" onClick={() => setAdding(true)}>
              + Carregar documento
            </button>
          </div>
        )}
      </div>

      {notice && (
        <p className={`foods-notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      {adding && (
        <UploadForm
          title="Carregar documento para a biblioteca"
          submitLabel="Carregar"
          onCancel={() => setAdding(false)}
          onUpload={async (file, name, category) => {
            if (await act(() => repository.upload(file, name, category), `"${name.trim()}" está na biblioteca.`)) setAdding(false)
          }}
        />
      )}

      {removing && (
        <div className="foods-intro" role="alert">
          <p>{removeWarning(removing)}</p>
          <div className="form-actions">
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={async () => {
                if (await act(() => repository.remove(removing), `"${removing.name}" foi retirado da biblioteca.`)) setRemoving(null)
              }}
            >
              Retirar{removing.patients ? ' da biblioteca e das pacientes' : ''}
            </button>
            <button type="button" className="button secondary" onClick={() => setRemoving(null)} disabled={busy}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      <input
        ref={replaceInput}
        type="file"
        accept={ACCEPT}
        hidden
        aria-label="Novo ficheiro"
        data-testid="replace-file"
        onChange={(e) => void onReplace(e.target.files?.[0] ?? null)}
      />

      {docs === null ? (
        !notice && <p className="muted">A carregar…</p>
      ) : docs.length === 0 ? (
        <div className="card">
          <p className="muted">A biblioteca ainda está vazia. Carregue o primeiro documento.</p>
        </div>
      ) : (
        <>
          <CategoryChips docs={docs} filter={filter} onChange={setFilter} />
          {shown.length === 0 ? (
            <div className="card">
              <p className="muted">Ainda não há {filter === 'all' ? 'documentos' : CATEGORY_GROUP[filter].toLowerCase()} na biblioteca.</p>
            </div>
          ) : (
            <ul className="doc-list card" aria-label="Documentos da biblioteca">
              {shown.map((d) => (
                <li key={d.id}>
                  <div className="doc-main">
                    {renaming?.id === d.id ? (
                      <div className="doc-rename">
                        <input
                          aria-label={`Novo nome para ${d.name}`}
                          value={renaming.name}
                          onChange={(e) => setRenaming({ ...renaming, name: e.target.value, error: undefined })}
                        />
                        <button type="button" className="button" onClick={() => void onRename()} disabled={busy}>
                          Guardar
                        </button>
                        <button type="button" className="button secondary" onClick={() => setRenaming(null)} disabled={busy}>
                          Cancelar
                        </button>
                        {renaming.error && <span className="field-error">{renaming.error}</span>}
                      </div>
                    ) : (
                      <span className="doc-name">{d.name}</span>
                    )}
                    <span className="muted small">
                      {dateLabel(d)} · {patientsLabel(d.patients)}
                    </span>
                    <span className="doc-category muted small">
                      Categoria
                      <CategorySelect
                        label={`Categoria de ${d.name}`}
                        value={d.category}
                        disabled={busy}
                        onChange={(category) => void onCategory(d, category)}
                      />
                    </span>
                  </div>
                  <div className="doc-actions">
                    <FileButtons doc={d} repository={repository} files={files} onError={(text) => setNotice({ text, error: true })} />
                    <button
                      type="button"
                      className="link"
                      disabled={busy}
                      aria-label={`Mudar o nome de ${d.name}`}
                      onClick={() => setRenaming({ id: d.id, name: d.name })}
                    >
                      Mudar o nome
                    </button>
                    <button
                      type="button"
                      className="link"
                      disabled={busy}
                      aria-label={`Trocar o ficheiro de ${d.name}`}
                      onClick={() => {
                        replaceFor.current = d
                        replaceInput.current?.click()
                      }}
                    >
                      Trocar ficheiro
                    </button>
                    <button
                      type="button"
                      className="link"
                      disabled={busy}
                      aria-label={`Retirar ${d.name}`}
                      onClick={() => {
                        setRemoving(d)
                        setNotice(null)
                      }}
                    >
                      Retirar
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </main>
  )
}

/** "Todos · Documentos de apoio · Receitas · Ferramentas", each with how many it shows. */
function CategoryChips({
  docs,
  filter,
  onChange,
}: {
  docs: LibraryDocument[]
  filter: CategoryFilter
  onChange: (filter: CategoryFilter) => void
}) {
  const counts = countByCategory(docs)
  const options: { value: CategoryFilter; label: string }[] = [
    { value: 'all', label: 'Todos' },
    ...CATEGORIES.map((c) => ({ value: c, label: CATEGORY_GROUP[c] })),
  ]
  return (
    <div className="chips" role="group" aria-label="Filtrar por categoria">
      {options.map((o) => (
        <button key={o.value} type="button" className="chip" aria-pressed={filter === o.value} onClick={() => onChange(o.value)}>
          {o.label} ({counts[o.value]})
        </button>
      ))}
    </div>
  )
}
