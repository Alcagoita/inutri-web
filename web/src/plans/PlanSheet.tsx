import { useCallback, useEffect, useMemo, useState } from 'react'
import { INSA_SOURCE } from '../foods/insa'
import { normalize } from '../foods/model'
import { PatientsError } from '../patients/repository'
import {
  WEEKDAYS,
  currentPlan,
  dayMicronutrients,
  dayTotals,
  feedbackDayLabel,
  formatValue,
  hasErrors,
  itemTotals,
  mealTotals,
  newPlanDates,
  planStateLabel,
  planToEnd,
  publishedHistory,
  publishedOn,
  usesInsa,
  validateSheet,
  versionLabel,
  workingVersion,
  type Plan,
  type PlanFood,
  type PlanVersion,
  type Sheet,
  type SheetErrors,
  type SheetMeal,
  type Totals,
} from './model'
import type { PlanRepository } from './repository'
import { PlanPrint } from './PlanPrint'
import { printPlan, type PrintProfessional } from './print'
import type { Profile } from '../profile/model'
import type { ProfileRepository } from '../profile/repository'
import { shortDate } from '../patients/model'
import type { Assessment } from '../needs/model'
import type { NeedsRepository } from '../needs/repository'
import type { Person } from './microTargets'
import { PlanTargets } from './PlanTargets'
import { PatientPlan } from './PatientPlan'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

let keys = 0
const newKey = () => `n${++keys}`

const COLUMNS: { key: keyof Totals; label: string }[] = [
  { key: 'kcal', label: 'Energia (kcal)' },
  { key: 'protein_g', label: 'Proteína (g)' },
  { key: 'carbs_g', label: 'Hidratos (g)' },
  { key: 'fat_g', label: 'Gordura (g)' },
  { key: 'fibre_g', label: 'Fibra (g)' },
]

/** Search box with up to 8 foods of the base; picking one adds it to the meal. */
function FoodPicker({ foods, mealName, onPick }: { foods: PlanFood[]; mealName: string; onPick: (f: PlanFood) => void }) {
  const [query, setQuery] = useState('')
  const found = useMemo(() => {
    const words = normalize(query).split(/\s+/).filter(Boolean)
    if (!words.length) return []
    return foods.filter((f) => words.every((w) => normalize(f.name).includes(w))).slice(0, 8)
  }, [foods, query])
  return (
    <div className="food-picker">
      <input
        type="search"
        placeholder="+ Alimento: procurar na base"
        aria-label={`Procurar alimento para ${mealName || 'esta refeição'}`}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {found.length > 0 && (
        <ul className="food-results">
          {found.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                className="link"
                onClick={() => {
                  onPick(f)
                  setQuery('')
                }}
              >
                {f.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {query.trim() && found.length === 0 && <p className="muted small">Nenhum alimento com este nome na base.</p>}
    </div>
  )
}

/**
 * The plan sheet (INU-10): one typical day, built by hand. Meals with foods of the base and grams; energy and
 * macronutrients add up per meal and per day. Works for every app status, "Sem app" included.
 */
export function PlanSheet({
  patient,
  repository,
  today,
  onSaved,
  professional = null,
  needs = null,
  profile = null,
}: {
  patient: { id: string; name: string; on_glp1: boolean; first_consult_date: string; next_consult_date?: string | null }
  repository: PlanRepository
  today: string
  /** Her name, signed in text on the PDF (INU-52), when her profile is not loaded. */
  professional?: string | null
  /** Called after a save, so the page header shows the new dates. */
  onSaved?: () => void
  /** The calculations: the targets of the last one sit at the top of the sheet, next to its sums (INU-85). */
  needs?: NeedsRepository | null
  /** Her licence number, phone and email, for the foot of every page of the PDF (INU-83). */
  profile?: ProfileRepository | null
}) {
  const [plans, setPlans] = useState<Plan[] | null>(null)
  const [versions, setVersions] = useState<PlanVersion[]>([])
  const [foods, setFoods] = useState<PlanFood[]>([])
  const [planId, setPlanId] = useState<string | null>(null)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [dirty, setDirty] = useState(false)
  const [errors, setErrors] = useState<SheetErrors>({})
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [confirmEnd, setConfirmEnd] = useState<{ publish: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  // undefined while loading or without the repository; null when there is no calculation yet.
  const [assessment, setAssessment] = useState<Assessment | null | undefined>(undefined)
  // undefined while loading, without the repository or when it fails: the sums then show without targets.
  const [person, setPerson] = useState<Person | null | undefined>(undefined)
  const [needsError, setNeedsError] = useState<string | null>(null)
  const [contacts, setContacts] = useState<Profile | null>(null)

  const open = useCallback(
    async (plan: Plan, all: PlanVersion[]) => {
      const working = workingVersion(all.filter((v) => v.plan_id === plan.id))
      const content = working ? await repository.content(working.id) : { note: '', meals: [] }
      setPlanId(plan.id)
      setSheet({ start_date: plan.start_date, end_date: plan.end_date, medication_weekday: plan.medication_weekday, ...content })
      setDirty(false)
      setErrors({})
      setConfirmEnd(null)
    },
    [repository],
  )

  const load = useCallback(
    async (focus?: string) => {
      try {
        const data = await repository.list(patient.id)
        setPlans(data.plans)
        setVersions(data.versions)
        const plan = data.plans.find((p) => p.id === focus) ?? currentPlan(data.plans, today)
        if (plan) await open(plan, data.versions)
        else setSheet(null)
      } catch (e) {
        setNotice({ text: message(e), error: true })
      }
    },
    [repository, patient.id, today, open],
  )

  useEffect(() => {
    void load()
    repository
      .foods()
      .then(setFoods)
      .catch((e) => setNotice({ text: message(e), error: true }))
  }, [load, repository])

  useEffect(() => {
    if (!needs) return
    needs
      .latest(patient.id)
      .then(setAssessment)
      .catch((e) => setNeedsError(message(e)))
    needs
      .person(patient.id)
      .then(setPerson)
      .catch((e) => setNeedsError(message(e)))
  }, [needs, patient.id])

  useEffect(() => {
    if (!profile) return
    // Without her profile the PDF still prints, with the name she signed in with.
    profile
      .load()
      .then(setContacts)
      .catch(() => setContacts(null))
  }, [profile])

  const signer: PrintProfessional = contacts
    ? { name: contacts.name || professional, license_number: contacts.license_number, phone: contacts.phone, email: contacts.email }
    : { name: professional }

  const planVersions = useMemo(() => versions.filter((v) => v.plan_id === planId), [versions, planId])
  const others = useMemo(() => (plans ?? []).filter((p) => p.id !== planId), [plans, planId])
  const ending = sheet ? planToEnd(others, sheet.start_date) : null

  function change(next: (s: Sheet) => Sheet) {
    setSheet((s) => (s ? next(s) : s))
    setDirty(true)
    setConfirmEnd(null)
  }
  const changeMeal = (key: string, next: (m: SheetMeal) => SheetMeal) =>
    change((s) => ({ ...s, meals: s.meals.map((m) => (m.key === key ? next(m) : m)) }))

  function startNew() {
    setPlanId(null)
    setSheet({ ...newPlanDates(plans ?? [], today), medication_weekday: null, note: '', meals: [] })
    setDirty(true)
    setErrors({})
    setNotice(null)
    setConfirmEnd(null)
  }

  async function save(publish: boolean, confirmed = false) {
    if (!sheet) return
    // Another plan running when this one starts ends the day before, once the professional confirms it.
    const checkAgainst = ending ? others.map((p) => (p.id === ending.plan.id ? { ...p, end_date: ending.end_date } : p)) : others
    const found = validateSheet(sheet, patient.on_glp1, checkAgainst)
    setErrors(found)
    if (hasErrors(found)) {
      setNotice({ text: 'Há campos por corrigir na folha.', error: true })
      return
    }
    if (ending && !confirmed) {
      setConfirmEnd({ publish })
      setNotice(null)
      return
    }
    setBusy(true)
    setNotice(null)
    setConfirmEnd(null)
    try {
      const id = await repository.save({
        patientId: patient.id,
        planId,
        versions: planVersions,
        sheet,
        publish,
        endOther: ending ? { planId: ending.plan.id, end_date: ending.end_date } : null,
      })
      await load(id)
      onSaved?.()
      setNotice({
        text: publish
          ? 'Plano publicado. Se a paciente tiver a app, é esta a versão que vê.'
          : 'Rascunho guardado. A app continua a mostrar a última versão publicada.',
      })
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      setBusy(false)
    }
  }

  if (plans === null)
    return notice ? (
      <p className="foods-notice error" role="alert">
        {notice.text}
      </p>
    ) : (
      <p className="muted">A carregar…</p>
    )

  const day = sheet ? dayTotals(sheet.meals) : null
  const history = publishedHistory(planVersions)

  return (
    <section className="plan" aria-label="Plano">
      {sheet && <PlanPrint plan={printPlan(sheet, patient, signer, today)} />}
      <div className="plan-head">
        <div>
          <h2>Plano de {patient.name}</h2>
          <p className="muted small">
            Escolha os alimentos e as quantidades; os valores nutricionais somam-se sozinhos. Cada plano é feito à mão.
          </p>
          {sheet && planId && <p className="small">{versionLabel(planVersions)}{dirty ? ' · alterações por guardar' : ''}</p>}
        </div>
        <div className="foods-actions">
          {plans.length > 0 && (
            <button type="button" className="button secondary" onClick={startNew} disabled={busy}>
              Novo plano
            </button>
          )}
          {sheet && (
            <>
              <button type="button" className="button secondary" onClick={() => window.print()} disabled={busy}>
                Imprimir / Guardar PDF
              </button>
              <button type="button" className="button secondary" onClick={() => void save(false)} disabled={busy}>
                Guardar rascunho
              </button>
              <button type="button" className="button" onClick={() => void save(true)} disabled={busy}>
                Publicar na app
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <p className={`foods-notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      {confirmEnd && ending && (
        <div className="foods-intro" role="alert">
          <p>
            Este plano começa antes do fim do plano de {shortDate(ending.plan.start_date)} a {shortDate(ending.plan.end_date, true)}.
            Ao continuar, esse plano passa a terminar a {shortDate(ending.end_date, true)}.
          </p>
          <div className="form-actions">
            <button type="button" className="button" onClick={() => void save(confirmEnd.publish, true)} disabled={busy}>
              Terminar o plano anterior e {confirmEnd.publish ? 'publicar' : 'guardar'}
            </button>
            <button type="button" className="button secondary" onClick={() => setConfirmEnd(null)} disabled={busy}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {needsError && (
        <p className="foods-notice error" role="alert">
          {needsError}
        </p>
      )}

      {!sheet ? (
        <div className="card">
          <p className="muted">{patient.name} ainda não tem plano.</p>
          <div>
            <button type="button" className="button" onClick={startNew}>
              Criar plano
            </button>
          </div>
        </div>
      ) : (
        <>
          {day && (
            <PlanTargets
              patientId={patient.id}
              day={day}
              micro={dayMicronutrients(sheet.meals)}
              assessment={assessment}
              person={person}
              today={today}
            />
          )}

          <div className="card plan-period">
            <h3>Período e terapêutica</h3>
            <div className="plan-fields">
              <div className="field">
                <label htmlFor="plan-start">Início</label>
                <input
                  id="plan-start"
                  type="date"
                  value={sheet.start_date}
                  onChange={(e) => change((s) => ({ ...s, start_date: e.target.value }))}
                  aria-invalid={errors.start_date ? true : undefined}
                />
                {errors.start_date && <span className="field-error">{errors.start_date}</span>}
              </div>
              <div className="field">
                <label htmlFor="plan-end">Fim</label>
                <input
                  id="plan-end"
                  type="date"
                  value={sheet.end_date}
                  onChange={(e) => change((s) => ({ ...s, end_date: e.target.value }))}
                  aria-invalid={errors.end_date ? true : undefined}
                />
                {errors.end_date && <span className="field-error">{errors.end_date}</span>}
              </div>
              {patient.on_glp1 && (
                <div className="field">
                  <label htmlFor="plan-weekday">Dia da toma (lembrete na app)</label>
                  <select
                    id="plan-weekday"
                    value={sheet.medication_weekday ?? ''}
                    onChange={(e) =>
                      change((s) => ({ ...s, medication_weekday: e.target.value === '' ? null : Number(e.target.value) }))
                    }
                  >
                    <option value="">Sem dia definido</option>
                    {WEEKDAYS.map((d, i) => (
                      <option key={d} value={i}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <p className="muted small">
              {feedbackDayLabel(patient.first_consult_date, today)} Um plano novo começa depois do fim deste; depois da data de
              fim, a app deixa de o mostrar.
            </p>
          </div>

          <div className="plan-split">
          <div className="card">
            <div className="plan-head">
              <h3>Folha do plano · dia tipo</h3>
              <button
                type="button"
                className="button secondary"
                onClick={() => change((s) => ({ ...s, meals: [...s.meals, { key: newKey(), name: '', items: [], time: '', patient_text: null, show_nutrition: true }] }))}
              >
                + Refeição
              </button>
            </div>
            {errors.meals && <p className="field-error">{errors.meals}</p>}
            {sheet.meals.length === 0 ? (
              <p className="muted">Ainda sem refeições. Acrescente a primeira.</p>
            ) : (
              <div className="table-scroll">
                <table className="plan-table">
                  <thead>
                    <tr>
                      <th>Alimento</th>
                      <th className="num">Quantidade (g)</th>
                      {COLUMNS.map((c) => (
                        <th key={c.key} className="num">
                          {c.label}
                        </th>
                      ))}
                      <th>
                        <span className="visually-hidden">Retirar</span>
                      </th>
                    </tr>
                  </thead>
                  {sheet.meals.map((m, index) => {
                    const sub = mealTotals(m)
                    return (
                      <tbody key={m.key}>
                        <tr className="meal-row">
                          <td colSpan={2 + COLUMNS.length}>
                            <input
                              className="meal-name"
                              aria-label={`Nome da refeição ${index + 1}`}
                              placeholder="Nome da refeição"
                              value={m.name}
                              onChange={(e) => changeMeal(m.key, (x) => ({ ...x, name: e.target.value }))}
                            />
                          </td>
                          <td>
                            <button
                              type="button"
                              className="link"
                              aria-label={`Retirar a refeição ${m.name || index + 1}`}
                              onClick={() => change((s) => ({ ...s, meals: s.meals.filter((x) => x.key !== m.key) }))}
                            >
                              Retirar
                            </button>
                          </td>
                        </tr>
                        {m.items.map((i) => {
                          const v = itemTotals(i)
                          const error = errors.grams?.[i.key]
                          return (
                            <tr key={i.key}>
                              <td>{i.food.name}</td>
                              <td className="num">
                                <input
                                  className="grams"
                                  inputMode="decimal"
                                  aria-label={`Quantidade de ${i.food.name} em gramas`}
                                  value={i.grams}
                                  aria-invalid={error ? true : undefined}
                                  title={error}
                                  onChange={(e) =>
                                    changeMeal(m.key, (x) => ({
                                      ...x,
                                      items: x.items.map((y) => (y.key === i.key ? { ...y, grams: e.target.value } : y)),
                                    }))
                                  }
                                />
                              </td>
                              {COLUMNS.map((c) => (
                                <td key={c.key} className="num">
                                  {formatValue(c.key, v[c.key])}
                                </td>
                              ))}
                              <td>
                                <button
                                  type="button"
                                  className="link"
                                  aria-label={`Retirar ${i.food.name}`}
                                  onClick={() => changeMeal(m.key, (x) => ({ ...x, items: x.items.filter((y) => y.key !== i.key) }))}
                                >
                                  Retirar
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                        <tr className="subtotal">
                          <td colSpan={2}>
                            <FoodPicker
                              foods={foods}
                              mealName={m.name}
                              onPick={(food) =>
                                changeMeal(m.key, (x) => ({ ...x, items: [...x.items, { key: newKey(), food, grams: '100' }] }))
                              }
                            />
                          </td>
                          {COLUMNS.map((c) => (
                            <td key={c.key} className="num">
                              {formatValue(c.key, sub[c.key])}
                            </td>
                          ))}
                          <td className="muted small">Subtotal</td>
                        </tr>
                      </tbody>
                    )
                  })}
                  {day && (
                    <tfoot>
                      <tr className="day-total">
                        <td colSpan={2}>Total do dia</td>
                        {COLUMNS.map((c) => (
                          <td key={c.key} className="num">
                            {formatValue(c.key, day[c.key])}
                          </td>
                        ))}
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}
            {Object.keys(errors.grams ?? {}).length > 0 && (
              <p className="field-error">Cada alimento precisa de uma quantidade em gramas, maior que 0.</p>
            )}
            {usesInsa(sheet.meals) && <p className="foods-source">{INSA_SOURCE}</p>}
          </div>

          <PatientPlan meals={sheet.meals} timeError={errors.times} onChange={changeMeal} />
          </div>

          <div className="card">
            <div className="field">
              <label htmlFor="plan-note">Nota para {patient.name.split(' ')[0]}</label>
              <textarea
                id="plan-note"
                rows={3}
                value={sheet.note}
                onChange={(e) => change((s) => ({ ...s, note: e.target.value }))}
              />
              <span className="muted small">Aparece no topo do plano, na app.</span>
            </div>
          </div>
        </>
      )}

      {plans.length > 0 && (
        <div className="card">
          <h3>Histórico</h3>
          <ul className="plan-history">
            {[...plans]
              .sort((a, b) => b.start_date.localeCompare(a.start_date))
              .map((p) => {
                const published = publishedHistory(versions.filter((v) => v.plan_id === p.id))
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="link"
                      aria-current={p.id === planId ? 'true' : undefined}
                      onClick={() => void open(p, versions)}
                    >
                      {shortDate(p.start_date)} – {shortDate(p.end_date, true)}
                    </button>{' '}
                    <span className="muted small">
                      {planStateLabel(p, today)} ·{' '}
                      {published.length === 0
                        ? 'nenhuma versão publicada'
                        : published.map((v) => `v${v.version} a ${publishedOn(v)}`).join(', ')}
                    </span>
                  </li>
                )
              })}
          </ul>
          {planId && history.length > 0 && (
            <p className="muted small">As versões publicadas ficam guardadas; a app mostra só a mais recente.</p>
          )}
        </div>
      )}
    </section>
  )
}
