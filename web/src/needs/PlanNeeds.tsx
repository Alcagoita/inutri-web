import { shortDate } from '../patients/model'
import { patientHref } from '../patients/summary'
import { BMI_CLASS_LABEL, factorLabel, litres, macroGrams, needs, oneDecimal, whole, type Assessment } from './model'

/**
 * The last calculation saved in "Necessidades", at the top of the plan sheet (INU-85), so the professional builds
 * the plan against it. Website only: the plan printout and the app never show it.
 */
export function PlanNeeds({ patientId, assessment }: { patientId: string; assessment: Assessment | null }) {
  const link = (
    <a href={patientHref(patientId, 'necessidades')} className="link">
      {assessment ? 'Ver no separador Necessidades' : 'Calcular no separador Necessidades'}
    </a>
  )
  if (!assessment)
    return (
      <section className="card plan-needs" aria-label="Necessidades nutricionais">
        <p className="muted">Ainda não há cálculo das necessidades.</p>
        <div>{link}</div>
      </section>
    )

  const a = assessment
  const r = needs(a)
  const g = macroGrams({ kcal: a.target_kcal, protein: a.protein_pct, carbs: a.carbs_pct, fat: a.fat_pct })
  const items: [string, string][] = [
    ['Peso', `${oneDecimal(a.weight_kg)} kg`],
    ['IMC', `${oneDecimal(r.bmi)} kg/m² · ${BMI_CLASS_LABEL[r.bmiClass]}`],
    ['Peso ideal', `${oneDecimal(r.ideal)} kg`],
    ...(r.usesAdjusted ? ([['Peso ajustado', `${oneDecimal(r.adjusted)} kg`]] as [string, string][]) : []),
    ['Energia', `${whole(a.target_kcal)} kcal/dia`],
    ['Proteína', `${g.protein} g · ${factorLabel(a.protein_pct)} %`],
    ['Hidratos de carbono', `${g.carbs} g · ${factorLabel(a.carbs_pct)} %`],
    ['Gordura', `${g.fat} g · ${factorLabel(a.fat_pct)} %`],
    ['Necessidades hídricas', `${litres(r.water)} por dia`],
  ]
  return (
    <details className="card plan-needs" open aria-label="Necessidades nutricionais">
      <summary>
        <h3>Necessidades · cálculo de {shortDate(a.assessed_on, true)}</h3>
      </summary>
      <dl className="needs-results">
        {items.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div>{link}</div>
    </details>
  )
}
