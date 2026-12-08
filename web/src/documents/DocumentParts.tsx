import { useState, type FormEvent } from 'react'
import { PatientsError } from '../patients/repository'
import { printFile, startDownload } from './files'
import {
  ACCEPT,
  CATEGORIES,
  CATEGORY_LABEL,
  checkFile,
  checkName,
  DEFAULT_CATEGORY,
  isCategory,
  nameFromFile,
  type DocumentCategory,
  type LibraryDocument,
} from './model'
import type { DocumentRepository } from './repository'

export function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

/** How a file reaches her: download it, or print it from the browser. Swappable in tests. */
export interface FileActions {
  download(url: string): void
  print(url: string): Promise<void>
}

export const browserFiles: FileActions = { download: startDownload, print: printFile }

/** The three categories, "Documento de apoio" first. */
export function CategorySelect({
  id,
  label,
  value,
  disabled,
  onChange,
}: {
  id?: string
  label?: string
  value: DocumentCategory
  disabled?: boolean
  onChange: (category: DocumentCategory) => void
}) {
  return (
    <select
      id={id}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => {
        if (isCategory(e.target.value)) onChange(e.target.value)
      }}
    >
      {CATEGORIES.map((c) => (
        <option key={c} value={c}>
          {CATEGORY_LABEL[c]}
        </option>
      ))}
    </select>
  )
}

/** A new document: a file, its name (taken from the file, editable) and its category ("Documento de apoio" by default). */
export function UploadForm({
  title,
  submitLabel,
  onUpload,
  onCancel,
}: {
  title: string
  submitLabel: string
  onUpload: (file: File, name: string, category: DocumentCategory) => Promise<void>
  onCancel: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [name, setName] = useState('')
  const [category, setCategory] = useState<DocumentCategory>(DEFAULT_CATEGORY)
  const [errors, setErrors] = useState<{ file?: string; name?: string }>({})
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found = { file: checkFile(file) ?? undefined, name: checkName(name) ?? undefined }
    setErrors(found)
    if (found.file || found.name) return
    setBusy(true)
    try {
      await onUpload(file!, name, category)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="doc-form" onSubmit={submit} noValidate aria-label={title}>
      <h3>{title}</h3>
      <div className="doc-fields">
        <div className="field">
          <label htmlFor="doc-file">Ficheiro (PDF ou imagem, até 10 MB)</label>
          <input
            id="doc-file"
            type="file"
            accept={ACCEPT}
            aria-invalid={errors.file ? true : undefined}
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null
              setFile(f)
              if (f && !name.trim()) setName(nameFromFile(f.name))
            }}
          />
          {errors.file && <span className="field-error">{errors.file}</span>}
        </div>
        <div className="field">
          <label htmlFor="doc-name">Nome</label>
          <input id="doc-name" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={errors.name ? true : undefined} />
          {errors.name && <span className="field-error">{errors.name}</span>}
        </div>
        <div className="field">
          <label htmlFor="doc-category">Categoria</label>
          <CategorySelect id="doc-category" value={category} onChange={setCategory} />
        </div>
      </div>
      <div className="form-actions">
        <button type="submit" className="button" disabled={busy}>
          {busy ? 'A carregar…' : submitLabel}
        </button>
        <button type="button" className="button secondary" onClick={onCancel} disabled={busy}>
          Cancelar
        </button>
      </div>
    </form>
  )
}

/** "Descarregar" and "Imprimir" for one document. */
export function FileButtons({
  doc,
  repository,
  files,
  onError,
}: {
  doc: LibraryDocument
  repository: DocumentRepository
  files: FileActions
  onError: (text: string) => void
}) {
  const [busy, setBusy] = useState(false)
  async function run(download: boolean) {
    setBusy(true)
    try {
      const url = await repository.link(doc, download)
      if (download) files.download(url)
      else await files.print(url)
    } catch (e) {
      onError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button type="button" className="link" onClick={() => void run(true)} disabled={busy} aria-label={`Descarregar ${doc.name}`}>
        Descarregar
      </button>
      <button type="button" className="link" onClick={() => void run(false)} disabled={busy} aria-label={`Imprimir ${doc.name}`}>
        Imprimir
      </button>
    </>
  )
}
