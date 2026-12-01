import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import { filterFoods, planInsaImport, type FoodFilter } from './filter'
import {
  emptyForm,
  formFromFood,
  NUTRIENT_LABEL,
  sourceAfterEdit,
  supermarketsLabel,
  validateForm,
  type FoodForm,
  type FormErrors,
} from './form'
import { INSA_SOURCE, INSA_TABLE, parseInsaWorkbook, type Sheet } from './insa'
import {
  formatNumber,
  isOptional,
  NUTRIENTS,
  SECTIONS,
  SECTION_LABEL,
  SOURCE_LABEL,
  SUPERMARKETS,
  SUPERMARKET_LABEL,
  type Food,
  type Nutrients,
  type Section,
  type Supermarket,
} from './model'
import { OWN_TABLE_HELP, parseOwnTable } from './ownTable'
import { FoodsError, type FoodsRepository } from './repository'

/** Short column titles; the full name is in each title's tooltip. */
const COLUMN_TITLE: Record<keyof Nutrients, string> = {
  kcal: 'kcal',
  protein_g: 'Proteína',
  carbs_g: 'Hidratos',
  sugars_g: 'Açúcares',
  fat_g: 'Gordura',
  saturated_fat_g: 'Saturada',
  fibre_g: 'Fibra',
  calcium_mg: 'Cálcio (mg)',
}

/** Rows drawn at once; the search finds the rest. */
export const MAX_ROWS = 200

export type ReadWorkbook = (file: File) => Promise<Sheet[]>

const readWithLibrary: ReadWorkbook = async (file) => {
  const { default: readXlsxFile } = await import('read-excel-file/browser')
  return (await readXlsxFile(file)) as Sheet[]
}

type Notice = { kind: 'ok' | 'error'; text: string; details?: string[] }

const SOURCE_FILTERS: { value: FoodFilter['source']; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'insa', label: 'Tabela INSA' },
  { value: 'edited', label: 'Editados por si' },
  { value: 'manual', label: 'Adicionados à mão' },
]

const message = (e: unknown) => (e instanceof FoodsError ? e.message : 'Algo correu mal. Tente outra vez.')

export function FoodsPage({
  repository,
  readWorkbook = readWithLibrary,
}: {
  repository: FoodsRepository | null
  readWorkbook?: ReadWorkbook
}) {
  const [foods, setFoods] = useState<Food[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [filter, setFilter] = useState<FoodFilter>({ query: '', source: 'all', section: 'all' })
  const [editing, setEditing] = useState<Food | null>(null)
  const [form, setForm] = useState<FoodForm>(emptyForm)
  const [errors, setErrors] = useState<FormErrors>({})
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)

  const load = useCallback(async () => {
    if (!repository) return
    try {
      setFoods(await repository.list())
      setLoadError(null)
    } catch (e) {
      setLoadError(message(e))
    }
  }, [repository])

  useEffect(() => {
    void load()
  }, [load])

  const shown = useMemo(() => (foods ? filterFoods(foods, filter) : []), [foods, filter])

  function startNew() {
    setEditing(null)
    setForm(emptyForm())
    setErrors({})
  }

  function startEdit(food: Food) {
    setEditing(food)
    setForm(formFromFood(food))
    setErrors({})
    document.getElementById('food-name')?.focus()
  }

  async function onSave(event: FormEvent) {
    event.preventDefault()
    if (!repository) return
    const checked = validateForm(form)
    if (!checked.draft) return setErrors(checked.errors)
    setErrors({})
    setBusy(true)
    try {
      if (editing) {
        await repository.update(editing.id, checked.draft, sourceAfterEdit(editing, checked.draft), form.supermarkets)
        setNotice({ kind: 'ok', text: `Guardado: ${checked.draft.name}.` })
      } else {
        await repository.create(checked.draft, form.supermarkets)
        setNotice({ kind: 'ok', text: `Adicionado: ${checked.draft.name}.` })
      }
      startNew()
      await load()
    } catch (e) {
      setNotice({ kind: 'error', text: message(e) })
    } finally {
      setBusy(false)
    }
  }

  async function onImport(event: ChangeEvent<HTMLInputElement>, kind: 'insa' | 'own') {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !repository || !foods) return
    setBusy(true)
    setNotice(null)
    try {
      let sheets: Sheet[]
      try {
        sheets = await readWorkbook(file)
      } catch {
        return setNotice({ kind: 'error', text: 'Não foi possível ler o ficheiro. Use um Excel (.xlsx).' })
      }
      if (kind === 'insa') {
        const parsed = parseInsaWorkbook(sheets)
        if (!parsed.ok) return setNotice({ kind: 'error', text: parsed.error })
        const plan = planInsaImport(parsed.foods, foods)
        await repository.importInsa(plan.write)
        const kept = plan.keptEdited > 0 ? ` ${plan.keptEdited} alimentos editados por si ficaram como estavam.` : ''
        setNotice({
          kind: 'ok',
          text: `Tabela do INSA v${parsed.version}: ${plan.write.length} alimentos importados.${kept}`,
          details: parsed.skipped,
        })
      } else {
        const parsed = parseOwnTable(
          sheets,
          foods.map((f) => f.name),
        )
        if (!parsed.ok) return setNotice({ kind: 'error', text: parsed.error })
        await repository.importOwn(parsed.foods)
        setNotice({
          kind: 'ok',
          text: `${parsed.foods.length} alimentos adicionados à mão.${parsed.skipped.length ? ` ${parsed.skipped.length} linhas ficaram de fora.` : ''}`,
          details: parsed.skipped,
        })
      }
      await load()
    } catch (e) {
      setNotice({ kind: 'error', text: message(e) })
    } finally {
      setBusy(false)
    }
  }

  function toggleSupermarket(s: Supermarket) {
    setForm((f) => ({
      ...f,
      supermarkets: f.supermarkets.includes(s) ? f.supermarkets.filter((x) => x !== s) : [...f.supermarkets, s],
    }))
  }

  return (
    <div className="foods-page">
      <header className="topbar">
        <div className="topbar-inner">
          <span className="topbar-name">{__APP_NAME__}</span>
          <nav aria-label="Secções do website">
            <a href="#/alimentos" aria-current="page">
              Alimentos
            </a>
          </nav>
        </div>
      </header>

      <main className="foods">
        <div className="foods-head">
          <div>
            <h1>Base de alimentos</h1>
            <p className="muted">Valores por 100 g. Usada em todas as folhas de plano.</p>
          </div>
          <div className="foods-actions">
            <label className={`button secondary${busy || !foods ? ' disabled' : ''}`}>
              Importar tabela do INSA
              <input
                type="file"
                accept=".xlsx"
                className="visually-hidden"
                disabled={busy || !foods}
                onChange={(e) => onImport(e, 'insa')}
              />
            </label>
            <label className={`button secondary${busy || !foods ? ' disabled' : ''}`} title={OWN_TABLE_HELP}>
              Importar tabela própria
              <input
                type="file"
                accept=".xlsx"
                className="visually-hidden"
                disabled={busy || !foods}
                onChange={(e) => onImport(e, 'own')}
              />
            </label>
            <button type="button" className="button" onClick={startNew}>
              + Adicionar alimento à mão
            </button>
          </div>
        </div>

        <div className="foods-intro">
          <p>
            A base parte da Tabela da Composição de Alimentos do INSA (Instituto Ricardo Jorge). Pode editar qualquer
            alimento e adicionar os seus à mão, um a um ou a partir de uma tabela própria em Excel. Cada alimento tem uma
            secção (fruta, legumes, laticínios…), usada para arrumar o guia de compras. Os supermercados que marcar em
            cada alimento definem o guia de compras das pacientes.
          </p>
        </div>

        {notice && (
          <div className={`foods-notice ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
            <p>{notice.text}</p>
            {notice.details && notice.details.length > 0 && (
              <details>
                <summary>Ver as linhas que ficaram de fora ({notice.details.length})</summary>
                <ul>
                  {notice.details.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        <div className="foods-body">
          <section className="card foods-list" aria-labelledby="foods-title">
            <h2 id="foods-title">Alimentos{foods ? ` (${shown.length})` : ''}</h2>
            <div className="foods-filters">
              <label className="visually-hidden" htmlFor="food-search">
                Procurar alimento
              </label>
              <input
                id="food-search"
                type="search"
                placeholder="Procurar alimento"
                value={filter.query}
                onChange={(e) => setFilter({ ...filter, query: e.target.value })}
              />
              <div className="chips" role="group" aria-label="Origem">
                {SOURCE_FILTERS.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    className="chip"
                    aria-pressed={filter.source === s.value}
                    onClick={() => setFilter({ ...filter, source: s.value })}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <label className="visually-hidden" htmlFor="food-section-filter">
                Secção
              </label>
              <select
                id="food-section-filter"
                value={filter.section}
                onChange={(e) => setFilter({ ...filter, section: e.target.value as Section | 'all' })}
              >
                <option value="all">Todas as secções</option>
                {SECTIONS.map((s) => (
                  <option key={s} value={s}>
                    {SECTION_LABEL[s]}
                  </option>
                ))}
              </select>
            </div>

            {!repository && <p className="muted">O servidor ainda não está configurado neste website.</p>}
            {loadError && (
              <p className="foods-notice error" role="alert">
                {loadError}
              </p>
            )}
            {repository && !foods && !loadError && <p className="muted">A carregar…</p>}

            {foods && (
              <div className="table-scroll">
                <table className="foods-table">
                  <thead>
                    <tr>
                      <th scope="col">Alimento</th>
                      <th scope="col">Secção</th>
                      {NUTRIENTS.map((k) => (
                        <th key={k} scope="col" className="num" title={NUTRIENT_LABEL[k]}>
                          {COLUMN_TITLE[k]}
                        </th>
                      ))}
                      <th scope="col">Onde encontro</th>
                      <th scope="col">Origem</th>
                      <th scope="col">
                        <span className="visually-hidden">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.slice(0, MAX_ROWS).map((f) => (
                      <tr key={f.id}>
                        <td className="food-name">{f.name}</td>
                        <td>{SECTION_LABEL[f.section]}</td>
                        {NUTRIENTS.map((k) => (
                          <td key={k} className="num">
                            {formatNumber(f[k])}
                          </td>
                        ))}
                        <td>{supermarketsLabel(f.supermarkets)}</td>
                        <td>
                          <span className={`source source-${f.source}`}>{SOURCE_LABEL[f.source]}</span>
                        </td>
                        <td>
                          <button type="button" className="link" aria-label={`Editar ${f.name}`} onClick={() => startEdit(f)}>
                            Editar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {shown.length === 0 && <p className="muted">Nenhum alimento com estes filtros.</p>}
                {shown.length > MAX_ROWS && (
                  <p className="muted">
                    A mostrar {MAX_ROWS} de {shown.length}. Procure pelo nome para encontrar os outros.
                  </p>
                )}
              </div>
            )}
            <p className="foods-source">{INSA_SOURCE}</p>
          </section>

          <section className="card foods-form" aria-labelledby="food-form-title">
            <h2 id="food-form-title">{editing ? `Editar ${editing.name}` : 'Adicionar alimento à mão'}</h2>
            <p className="muted">
              {editing?.source === 'insa'
                ? `Alimento da tabela do INSA v${INSA_TABLE.version}. Se mudar o nome, a secção ou os valores, passa a "Editado por si" e uma nova importação não o altera.`
                : 'Escreva os valores por 100 g, por exemplo do rótulo. Açúcares, saturada e cálcio podem ficar sem valor.'}
            </p>
            <form onSubmit={onSave} noValidate>
              <div className="field">
                <label htmlFor="food-name">Nome</label>
                <input
                  id="food-name"
                  value={form.name}
                  aria-invalid={!!errors.name}
                  aria-describedby={errors.name ? 'food-name-error' : undefined}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
                {errors.name && (
                  <span className="field-error" id="food-name-error">
                    {errors.name}
                  </span>
                )}
              </div>
              <div className="field">
                <label htmlFor="food-section">Secção</label>
                <select
                  id="food-section"
                  value={form.section}
                  onChange={(e) => setForm({ ...form, section: e.target.value as Section })}
                >
                  {SECTIONS.map((s) => (
                    <option key={s} value={s}>
                      {SECTION_LABEL[s]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="nutrients">
                {NUTRIENTS.map((k) => (
                  <div className="field" key={k}>
                    <label htmlFor={`food-${k}`}>{NUTRIENT_LABEL[k]}</label>
                    <input
                      id={`food-${k}`}
                      inputMode="decimal"
                      placeholder={isOptional(k) ? 'Sem valor' : undefined}
                      value={form[k]}
                      aria-invalid={!!errors[k]}
                      aria-describedby={errors[k] ? `food-${k}-error` : undefined}
                      onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                    />
                    {errors[k] && (
                      <span className="field-error" id={`food-${k}-error`}>
                        {errors[k]}
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <fieldset className="supermarkets">
                <legend>Onde se encontra (aparece no guia de compras da app)</legend>
                {SUPERMARKETS.map((s) => (
                  <label key={s} className="check">
                    <input type="checkbox" checked={form.supermarkets.includes(s)} onChange={() => toggleSupermarket(s)} />
                    {SUPERMARKET_LABEL[s]}
                  </label>
                ))}
              </fieldset>
              <div className="form-actions">
                <button type="submit" className="button" disabled={busy || !repository}>
                  Guardar alimento
                </button>
                {editing && (
                  <button type="button" className="button secondary" onClick={startNew}>
                    Cancelar
                  </button>
                )}
              </div>
            </form>
          </section>
        </div>
      </main>
    </div>
  )
}
