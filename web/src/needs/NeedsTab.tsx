import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { PrivateBadge } from '../clinical/ClinicalRecordTab'
import { SEX_LABEL } from '../clinical/model'
import { shortDate } from '../patients/model'
import { PatientsError } from '../patients/repository'
import { patientHref } from '../patients/summary'
import {
  ACTIVITY_FACTOR,
  BMI_CLASS_LABEL,
  OBJECTIVES,
  WAIST_RISK_LABEL,
  factorLabel,
  listPt,
  litres,
  macroGrams,
  missingFromRecord,
  needs,
  oneDecimal,
  readInputs,
  readTargets,
  sortAssessments,
  startingForm,
  startingTargets,
  targetsToForm,
  validateAssessment,
  whole,
  type Assessment,
  type NeedsErrors,
  type NeedsForm,
  type NeedsResults,
  type Objective,
  type StartingData,
  type Targets,
} from './model'
import type { NeedsRepository } from './repository'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

type Loaded = StartingData & { assessments: Assessment[] }

/** One worked-out value in its own card (INU-85). */
function ResultCard({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="card needs-card" aria-labelledby={id}>
      <h4 id={id}>{title}</h4>
      {children}
    </section>
  )
}

/** The worked-out values, each calculation in its own card. */
function Results({ r, waist }: { r: NeedsResults; waist: number | null }) {
  const [low, high] = r.range
  return (
    <div className="needs-cards">
      <ResultCard id="nd-r-bmi" title="IMC">
        <p>
          {oneDecimal(r.bmi)} kg/m² · {BMI_CLASS_LABEL[r.bmiClass]}
        </p>
      </ResultCard>
      <ResultCard id="nd-r-waist" title="Perímetro da cintura">
        <p>{waist === null || !r.waistRisk ? 'Sem medição' : `${oneDecimal(waist)} cm · ${WAIST_RISK_LABEL[r.waistRisk]}`}</p>
      </ResultCard>
      <ResultCard id="nd-r-ideal" title="Peso ideal">
        <p>
          {oneDecimal(r.ideal)} kg · intervalo saudável {oneDecimal(low)}–{oneDecimal(high)} kg
        </p>
      </ResultCard>
      <ResultCard id="nd-r-adjusted" title="Peso ajustado">
        <p>
          {oneDecimal(r.adjusted)} kg · {r.usesAdjusted ? 'usado (IMC ≥ 30)' : 'não usado (IMC abaixo de 30)'}
        </p>
      </ResultCard>
      <ResultCard id="nd-r-energy" title="Metabolismo basal e necessidades energéticas">
        <dl className="needs-results">
          <div>
            <dt>Metabolismo basal</dt>
            <dd>{whole(r.basal)} kcal/dia</dd>
          </div>
          <div>
            <dt>Necessidades energéticas</dt>
            <dd>{whole(r.energy)} kcal/dia</dd>
          </div>
        </dl>
      </ResultCard>
      <ResultCard id="nd-r-water" title="Necessidades hídricas">
        <p>{litres(r.water)} por dia</p>
      </ResultCard>
    </div>
  )
}

function Macros({ t }: { t: Targets }) {
  const g = macroGrams(t)
  return (
    <table className="needs-macros">
      <thead>
        <tr>
          <th>Macronutriente</th>
          <th>% da energia</th>
          <th>Gramas por dia</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Proteína</td>
          <td>{factorLabel(t.protein)} %</td>
          <td>{g.protein} g</td>
        </tr>
        <tr>
          <td>Hidratos de carbono</td>
          <td>{factorLabel(t.carbs)} %</td>
          <td>{g.carbs} g</td>
        </tr>
        <tr>
          <td>Gordura</td>
          <td>{factorLabel(t.fat)} %</td>
          <td>{g.fat} g</td>
        </tr>
      </tbody>
    </table>
  )
}

/**
 * The "Cálculos" tab (INU-78, renamed from "Necessidades" in INU-85): the nutrition-needs calculations decided in INU-76. Reference values for the
 * professional only: nothing is sent to the patient, it never reaches the app, and it does not make a plan.
 */
export function NeedsTab({
  patient,
  repository,
  today,
}: {
  patient: { id: string; name: string }
  repository: NeedsRepository
  today: string
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [form, setForm] = useState<NeedsForm | null>(null)
  /** False while the targets follow the data, the objective and the GLP-1 case; true once she types them. */
  const [manual, setManual] = useState(false)
  const [errors, setErrors] = useState<NeedsErrors>({})
  const [removing, setRemoving] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(
    async (keepForm = false) => {
      try {
        const data = await repository.load(patient.id)
        setLoaded(data)
        if (!keepForm) {
          setForm(startingForm(data, today))
          setManual(false)
        }
      } catch (e) {
        setNotice({ text: message(e), error: true })
      }
    },
    [repository, patient.id, today],
  )

  useEffect(() => {
    void load()
  }, [load])

  if (!loaded || !form)
    return notice ? (
      <p className="foods-notice error" role="alert">
        {notice.text}
      </p>
    ) : (
      <p className="muted">A carregar…</p>
    )

  const head = (
    <>
      <div className="clinical-head">
        <h2>Cálculos · {patient.name}</h2>
        <PrivateBadge />
      </div>
      <p className="muted small">Valores de referência para a nutricionista. Nada disto é enviado à paciente nem faz o plano.</p>
    </>
  )

  const missing = missingFromRecord(loaded.record)
  if (missing.length)
    return (
      <div className="clinical needs">
        {head}
        <section className="card" aria-label="Dados em falta">
          <p>Para calcular, falta na ficha clínica {listPt(missing)}.</p>
          <p>
            <a className="button secondary" href={patientHref(patient.id, 'ficha')}>
              Abrir a ficha clínica
            </a>
          </p>
        </section>
      </div>
    )

  const inputs = readInputs(form)
  const results = 'inputs' in inputs ? needs(inputs.inputs) : null
  const starting = results && 'inputs' in inputs ? startingTargets(results.energy, form.objective, form.glp1, results.reference) : null
  // While the targets follow the data, show the starting ones; once typed, show what she typed.
  const shown: NeedsForm = !manual && starting ? { ...form, ...targetsToForm(starting) } : form
  const targets = readTargets(shown)

  const set = (patch: Partial<NeedsForm>) => setForm({ ...form, ...patch })
  const setTarget = (patch: Partial<NeedsForm>) => {
    setForm({ ...shown, ...patch })
    setManual(true)
  }
  const field = (key: keyof NeedsForm, onChange: (patch: Partial<NeedsForm>) => void = set) => ({
    id: `nd-${key}`,
    value: shown[key] as string,
    onChange: (e: { target: { value: string } }) => onChange({ [key]: e.target.value }),
    'aria-invalid': errors[key] ? true : undefined,
  })
  const fieldError = (key: keyof NeedsForm | 'total') => errors[key] && <span className="field-error">{errors[key]}</span>

  async function onSave(event: FormEvent) {
    event.preventDefault()
    const result = validateAssessment(shown, today)
    if ('errors' in result) {
      setErrors(result.errors)
      setNotice({ text: 'Há campos por corrigir.', error: true })
      return
    }
    setErrors({})
    setBusy(true)
    setNotice(null)
    try {
      await repository.save(patient.id, result.assessment)
      await load(true)
      setNotice({ text: `Cálculo guardado com a data de ${shortDate(result.assessment.assessed_on, true)}.` })
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      setBusy(false)
    }
  }

  async function onRemove(id: string) {
    setBusy(true)
    setNotice(null)
    try {
      await repository.remove(id)
      setRemoving(null)
      await load(true)
      setNotice({ text: 'Cálculo apagado.' })
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      setBusy(false)
    }
  }

  const history = sortAssessments(loaded.assessments)

  return (
    <div className="clinical needs">
      {head}

      {notice && (
        <p className={`foods-notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      <form className="clinical-grid" onSubmit={onSave} noValidate aria-label="Cálculo">
        <div className="clinical-record">
          <section className="card" aria-labelledby="nd-data">
            <div className="clinical-section-head">
              <h3 id="nd-data">Dados de partida</h3>
              <span className="muted small">Da ficha clínica e das últimas medições confirmadas; pode alterá-los</span>
            </div>
            <div className="clinical-fields">
              <div className="field">
                <label htmlFor="nd-weight_kg">Peso (kg)</label>
                <input inputMode="decimal" {...field('weight_kg')} />
                {loaded.weight && <span className="muted small">Medido a {shortDate(loaded.weight.measured_on, true)}</span>}
                {fieldError('weight_kg')}
              </div>
              <div className="field">
                <label htmlFor="nd-waist_cm">Perímetro da cintura (cm)</label>
                <input inputMode="decimal" {...field('waist_cm')} />
                {loaded.waist && <span className="muted small">Medido a {shortDate(loaded.waist.measured_on, true)}</span>}
                {fieldError('waist_cm')}
              </div>
              <div className="field">
                <label htmlFor="nd-height_cm">Altura (cm)</label>
                <input inputMode="decimal" {...field('height_cm')} />
                {fieldError('height_cm')}
              </div>
              <div className="field">
                <label htmlFor="nd-age_years">Idade (anos)</label>
                <input inputMode="numeric" {...field('age_years')} />
                {fieldError('age_years')}
              </div>
              <div className="field">
                <label htmlFor="nd-sex">Género</label>
                <select {...field('sex')}>
                  <option value="">Escolher</option>
                  {(['female', 'male'] as const).map((s) => (
                    <option key={s} value={s}>
                      {SEX_LABEL[s]}
                    </option>
                  ))}
                </select>
                {fieldError('sex')}
              </div>
              <div className="field">
                <label htmlFor="nd-activity_factor">Fator de atividade</label>
                <input inputMode="decimal" {...field('activity_factor')} />
                <span className="muted small">
                  Sedentária {factorLabel(ACTIVITY_FACTOR.sedentary)} · moderada {factorLabel(ACTIVITY_FACTOR.moderate)} · intensa{' '}
                  {factorLabel(ACTIVITY_FACTOR.intense)}
                </span>
                {fieldError('activity_factor')}
              </div>
            </div>
          </section>

          <section className="needs-results-area" aria-labelledby="nd-results">
            <h3 id="nd-results">Resultados</h3>
            {results && 'inputs' in inputs ? (
              <Results r={results} waist={inputs.inputs.waist_cm} />
            ) : (
              <p className="card muted">Complete ou corrija os dados de partida para ver os resultados.</p>
            )}
          </section>
        </div>

        <div className="clinical-side">
          <section className="card" aria-labelledby="nd-targets">
            <h3 id="nd-targets">Objetivo e macronutrientes</h3>
            <fieldset className="supermarkets">
              <legend>Objetivo</legend>
              {(Object.keys(OBJECTIVES) as Objective[]).map((o) => (
                <label key={o} className="check">
                  <input type="radio" name="objective" value={o} checked={form.objective === o} onChange={() => set({ objective: o })} />
                  {OBJECTIVES[o].label}
                </label>
              ))}
            </fieldset>
            <label className="check">
              <input type="checkbox" checked={form.glp1} onChange={(e) => set({ glp1: e.target.checked })} />
              Caso clínico GLP-1 (proteína a partir de 1,2 g por kg)
            </label>
            <div className="clinical-fields">
              <div className="field">
                <label htmlFor="nd-target_kcal">Energia (kcal/dia)</label>
                <input inputMode="numeric" {...field('target_kcal', setTarget)} />
                {fieldError('target_kcal')}
              </div>
              <div className="field">
                <label htmlFor="nd-protein_pct">Proteína (%)</label>
                <input inputMode="decimal" {...field('protein_pct', setTarget)} />
                {fieldError('protein_pct')}
              </div>
              <div className="field">
                <label htmlFor="nd-carbs_pct">Hidratos de carbono (%)</label>
                <input inputMode="decimal" {...field('carbs_pct', setTarget)} />
                {fieldError('carbs_pct')}
              </div>
              <div className="field">
                <label htmlFor="nd-fat_pct">Gordura (%)</label>
                <input inputMode="decimal" {...field('fat_pct', setTarget)} />
                {fieldError('fat_pct')}
              </div>
            </div>
            {fieldError('total')}
            {'targets' in targets ? (
              <Macros t={targets.targets} />
            ) : (
              <p className="muted small">{'errors' in targets && targets.errors.total ? targets.errors.total : 'Os gramas aparecem quando a energia e as percentagens estiverem completas.'}</p>
            )}
            {manual && (
              <button type="button" className="link" onClick={() => setManual(false)}>
                Repor os valores de partida
              </button>
            )}
            <div className="field">
              <label htmlFor="nd-assessed_on">Data do cálculo</label>
              <input type="date" max={today} {...field('assessed_on')} />
              {fieldError('assessed_on')}
            </div>
            <div className="form-actions">
              <button type="submit" className="button" disabled={busy}>
                Guardar cálculo
              </button>
            </div>
          </section>

          <section className="card" aria-labelledby="nd-history">
            <h3 id="nd-history">Cálculos anteriores</h3>
            {history.length === 0 ? (
              <p className="muted small">Ainda não há cálculos guardados.</p>
            ) : (
              <ul className="notes needs-history">
                {history.map((a) => {
                  const r = needs(a)
                  const g = macroGrams({ kcal: a.target_kcal, protein: a.protein_pct, carbs: a.carbs_pct, fat: a.fat_pct })
                  return (
                    <li key={a.id}>
                      <strong>{shortDate(a.assessed_on, true)}</strong>
                      <span>
                        {oneDecimal(a.weight_kg)} kg · IMC {oneDecimal(r.bmi)} ({BMI_CLASS_LABEL[r.bmiClass]}) · {OBJECTIVES[a.objective].label}
                        {a.glp1 ? ' · GLP-1' : ''}
                      </span>
                      <span>
                        {whole(a.target_kcal)} kcal · proteína {factorLabel(a.protein_pct)} % ({g.protein} g) · hidratos{' '}
                        {factorLabel(a.carbs_pct)} % ({g.carbs} g) · gordura {factorLabel(a.fat_pct)} % ({g.fat} g)
                      </span>
                      <span className="note-actions">
                        {removing === a.id ? (
                          <>
                            <button type="button" className="link" disabled={busy} onClick={() => void onRemove(a.id)}>
                              Apagar mesmo
                            </button>
                            <button type="button" className="link" onClick={() => setRemoving(null)}>
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="link"
                            aria-label={`Apagar o cálculo de ${shortDate(a.assessed_on, true)}`}
                            onClick={() => setRemoving(a.id)}
                          >
                            Apagar
                          </button>
                        )}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>
      </form>
    </div>
  )
}
