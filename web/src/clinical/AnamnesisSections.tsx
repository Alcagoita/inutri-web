import { useEffect, useRef, useState, type FormEvent } from 'react'
import { TimeField } from '../time/TimeField'
import {
  NEW_MEAL,
  SECTIONS,
  formToContent,
  mealsToForm,
  planMeals,
  sectionStamp,
  sectionToForm,
  validateSection,
  type AnamnesisSection,
  type MealForm,
  type SectionForm,
  type SectionKey,
  type UsualDayMeal,
} from './anamnesis'
import type { ClinicalRepository } from './repository'

const sectionId = (key: SectionKey) => `an-${key}`

function initialForms(sections: readonly AnamnesisSection[]): Record<SectionKey, SectionForm> {
  return Object.fromEntries(
    SECTIONS.map((s) => [s.key, sectionToForm(s.key, sections.find((r) => r.section === s.key))]),
  ) as Record<SectionKey, SectionForm>
}

/**
 * The anamnesis by sections (INU-102, decided in INU-100), in the private clinical record: each section is saved on
 * its own and shows the date of its last change, and "Preenchido pela paciente em <data>" while her answers are in it.
 * A section nobody wrote yet is blank. The usual food day has one line per meal. Never in the app nor in the PDF.
 */
export function Anamnesis({
  patientId,
  sections,
  meals,
  repository,
  today,
  busy,
  act,
}: {
  patientId: string
  sections: AnamnesisSection[]
  meals: UsualDayMeal[]
  repository: ClinicalRepository
  today: string
  busy: boolean
  /** Runs the work, reloads the record and shows the notice; true when it worked. */
  act: (work: () => Promise<void>, done: string) => Promise<boolean>
}) {
  const [forms, setForms] = useState(() => initialForms(sections))
  const [mealLines, setMealLines] = useState<MealForm[]>(() => mealsToForm(meals))
  const [errors, setErrors] = useState<Partial<Record<SectionKey, string>>>({})
  const [mealErrors, setMealErrors] = useState<Record<number, string>>({})
  // After saving the meals, the lines take the saved rows (and their ids) once the record is loaded again.
  const resyncMeals = useRef(false)

  useEffect(() => {
    if (!resyncMeals.current) return
    resyncMeals.current = false
    setMealLines(mealsToForm(meals))
  }, [meals])

  async function onSave(event: FormEvent, key: SectionKey, label: string) {
    event.preventDefault()
    const problem = validateSection(key, forms[key], today)
    setErrors({ ...errors, [key]: problem ?? undefined })
    if (problem) return
    const content = formToContent(key, forms[key])
    const row = sections.find((r) => r.section === key)
    let plan = null
    if (key === 'usual_day') {
      const planned = planMeals(meals, mealLines)
      if ('errors' in planned) {
        setMealErrors(planned.errors)
        return
      }
      setMealErrors({})
      plan = planned
    }
    // A section still blank creates no row: it stays without a date.
    const writeSection = row || Object.keys(content).length > 0
    const worked = await act(async () => {
      if (writeSection) await repository.saveSection(patientId, key, content)
      if (plan) {
        resyncMeals.current = true
        await repository.saveMeals(patientId, plan)
      }
    }, `${label}: guardado.`)
    if (worked) setForms((f) => ({ ...f, [key]: sectionToForm(key, { section: key, content } as AnamnesisSection) }))
    else resyncMeals.current = false
  }

  const setMeal = (i: number, change: Partial<MealForm>) => setMealLines(mealLines.map((m, j) => (j === i ? { ...m, ...change } : m)))

  return (
    <section className="anamnesis" aria-labelledby="an-title">
      <div className="clinical-section-head">
        <h3 id="an-title">Anamnese</h3>
        <span className="muted small">Preenchida na primeira consulta, atualizável a qualquer momento</span>
      </div>
      <nav className="anamnesis-nav" aria-label="Secções da anamnese">
        {SECTIONS.map((s) => (
          <button
            key={s.key}
            type="button"
            className="anamnesis-chip"
            onClick={() => document.getElementById(sectionId(s.key))?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })}
          >
            {s.label}
          </button>
        ))}
      </nav>

      {SECTIONS.map((s) => {
        const row = sections.find((r) => r.section === s.key)
        const stamp = sectionStamp(row, s.key === 'usual_day' ? meals : [])
        const form = forms[s.key]
        return (
          <form
            key={s.key}
            id={sectionId(s.key)}
            className="card anamnesis-section"
            aria-labelledby={`${sectionId(s.key)}-title`}
            onSubmit={(e) => void onSave(e, s.key, s.label)}
            noValidate
          >
            <div className="clinical-section-head">
              <h4 id={`${sectionId(s.key)}-title`}>{s.label}</h4>
              <span className="muted small anamnesis-stamp">
                {stamp.patient && <span className="patient-filled">{stamp.patient}</span>}
                <span>{stamp.changed ?? 'Em branco'}</span>
              </span>
            </div>

            {s.key === 'usual_day' && (
              <div className="usual-day" aria-label="Refeições do dia">
                {mealLines.length === 0 && <p className="muted small">Ainda sem refeições.</p>}
                {mealLines.map((m, i) => (
                  <fieldset key={m.id ?? `new-${i}`} className="usual-meal">
                    <legend>
                      {m.name.trim() || `Refeição ${i + 1}`}
                      {m.filled_by === 'patient' && <span className="muted small"> · da paciente</span>}
                    </legend>
                    <div className="usual-meal-fields">
                      <div className="field">
                        <label htmlFor={`meal-${i}-name`}>Refeição</label>
                        <input id={`meal-${i}-name`} value={m.name} placeholder="Pequeno-almoço" onChange={(e) => setMeal(i, { name: e.target.value })} />
                      </div>
                      <div className="field">
                        <label htmlFor={`meal-${i}-time`}>Hora</label>
                        <TimeField id={`meal-${i}-time`} value={m.time} onChange={(time) => setMeal(i, { time })} invalid={!!mealErrors[i]} />
                      </div>
                      <div className="field">
                        <label htmlFor={`meal-${i}-place`}>Onde</label>
                        <input id={`meal-${i}-place`} value={m.place} onChange={(e) => setMeal(i, { place: e.target.value })} />
                      </div>
                      <div className="field wide">
                        <label htmlFor={`meal-${i}-foods`}>O que come e quantidade aproximada</label>
                        <textarea id={`meal-${i}-foods`} rows={2} value={m.foods} onChange={(e) => setMeal(i, { foods: e.target.value })} />
                      </div>
                      <div className="field">
                        <label htmlFor={`meal-${i}-drinks`}>Bebidas</label>
                        <input id={`meal-${i}-drinks`} value={m.drinks} onChange={(e) => setMeal(i, { drinks: e.target.value })} />
                      </div>
                    </div>
                    {mealErrors[i] && <span className="field-error">{mealErrors[i]}</span>}
                    <button
                      type="button"
                      className="link"
                      aria-label={`Retirar ${m.name.trim() || `refeição ${i + 1}`}`}
                      onClick={() => {
                        setMealLines(mealLines.filter((_, j) => j !== i))
                        setMealErrors({})
                      }}
                    >
                      Retirar refeição
                    </button>
                  </fieldset>
                ))}
                <div>
                  <button type="button" className="button secondary" onClick={() => setMealLines([...mealLines, { ...NEW_MEAL }])}>
                    Acrescentar refeição
                  </button>
                </div>
              </div>
            )}

            <div className="clinical-texts">
              {s.fields.map((f) => {
                const id = `${sectionId(s.key)}-${f.key}`
                const props = {
                  id,
                  value: form[f.key],
                  onChange: (e: { target: { value: string } }) => setForms({ ...forms, [s.key]: { ...form, [f.key]: e.target.value } }),
                }
                return (
                  <div className="field" key={f.key}>
                    <label htmlFor={id}>{f.label}</label>
                    {f.date ? (
                      <input type="date" max={today} {...props} aria-invalid={errors[s.key] ? true : undefined} />
                    ) : (
                      <textarea rows={f.rows} {...props} />
                    )}
                  </div>
                )
              })}
            </div>
            {errors[s.key] && <span className="field-error">{errors[s.key]}</span>}
            <div className="form-actions">
              <button type="submit" className="button" disabled={busy} aria-label={`Guardar ${s.label}`}>
                Guardar secção
              </button>
            </div>
          </form>
        )
      })}
    </section>
  )
}
