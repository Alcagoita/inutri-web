import {
  editPatientText,
  followsCalculations,
  mealValuesLabel,
  patientText,
  refreshFromCalculations,
  type SheetMeal,
} from './model'
import { TimeField } from '../time/TimeField'

/**
 * The "Plano da paciente" window (INU-79, INU-82), next to the calculations: per meal, the time, the text the
 * patient sees and whether she sees the meal's values. The text starts from the calculations and follows them
 * until the professional edits it. What is published is this, for every app status, "Sem app" included.
 */
export function PatientPlan({
  meals,
  timeError,
  onChange,
}: {
  meals: SheetMeal[]
  timeError?: string
  onChange: (key: string, next: (m: SheetMeal) => SheetMeal) => void
}) {
  return (
    <section className="card patient-plan" aria-label="Plano da paciente">
      <h3>Plano da paciente</h3>
      <p className="muted small">
        É isto que a paciente vê na app e no PDF. O texto parte dos cálculos; pode editá-lo à vontade.
      </p>
      {timeError && <p className="field-error">{timeError}</p>}
      {meals.length === 0 ? (
        <p className="muted">Acrescente uma refeição nos cálculos para começar.</p>
      ) : (
        meals.map((m, index) => {
          const name = m.name.trim() || `Refeição ${index + 1}`
          const follows = followsCalculations(m)
          const show = m.show_nutrition ?? true
          return (
            <div key={m.key} className="patient-meal">
              <div className="patient-meal-head">
                <h4>{name}</h4>
                <div className="field">
                  <label htmlFor={`time-${m.key}`}>Hora</label>
                  <TimeField
                    id={`time-${m.key}`}
                    aria-label={`Hora de ${name}`}
                    value={m.time ?? ''}
                    onChange={(time) => onChange(m.key, (x) => ({ ...x, time }))}
                  />
                </div>
              </div>
              <textarea
                aria-label={`Texto de ${name} para a paciente`}
                rows={Math.max(3, m.items.length + 1)}
                value={patientText(m)}
                onChange={(e) => onChange(m.key, (x) => editPatientText(x, e.target.value))}
              />
              <div className="patient-meal-status">
                {follows ? (
                  <span className="muted small">Acompanha os cálculos.</span>
                ) : (
                  <>
                    <span className="muted small">Texto editado: os cálculos já não o mudam.</span>
                    <button type="button" className="link" onClick={() => onChange(m.key, refreshFromCalculations)}>
                      Atualizar a partir dos cálculos
                    </button>
                  </>
                )}
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={show}
                  onChange={(e) => onChange(m.key, (x) => ({ ...x, show_nutrition: e.target.checked }))}
                />
                Mostrar valores nutricionais à paciente
              </label>
              {show && <p className="small">{mealValuesLabel(m)}</p>}
            </div>
          )
        })
      )}
    </section>
  )
}
