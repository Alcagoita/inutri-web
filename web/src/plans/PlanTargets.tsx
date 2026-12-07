import { shortDate } from '../patients/model'
import { patientHref } from '../patients/summary'
import { compareWithAssessment, factorLabel, macroGrams, oneDecimal, whole, type Assessment, type Comparison } from '../needs/model'
import { MICRONUTRIENTS, formatValue, type DayTotals, type Micronutrient, type MicroTotal } from './model'

/**
 * The top of the plan sheet (INU-85): the targets of the last calculation saved in "Cálculos" (energy and
 * macronutrients only), the plan's day sums next to them with the difference, and the day sums of the micronutrients.
 * Website only: the printout (PDF) and the app never show it. `assessment` is undefined while loading or without the
 * calculations repository, null when there is no calculation yet.
 */
export function PlanTargets({
  patientId,
  day,
  micro,
  assessment,
}: {
  patientId: string
  day: DayTotals
  micro: Record<Micronutrient, MicroTotal>
  assessment: Assessment | null | undefined
}) {
  const a = assessment ?? null
  const versus = a ? compareWithAssessment(day, a) : null
  const g = a ? macroGrams({ kcal: a.target_kcal, protein: a.protein_pct, carbs: a.carbs_pct, fat: a.fat_pct }) : null
  const pct = (n: number | null) => (n === null ? '' : ` · ${n} %`)
  const rows: { label: string; total: string; target: string; versus: Comparison | null }[] = [
    { label: 'Energia', total: `${formatValue('kcal', day.kcal)} kcal`, target: a ? `${whole(a.target_kcal)} kcal` : '', versus: versus?.kcal ?? null },
    {
      label: 'Proteína',
      total: `${formatValue('protein_g', day.protein_g)} g${pct(day.protein_pct)}`,
      target: a && g ? `${g.protein} g · ${factorLabel(a.protein_pct)} %` : '',
      versus: versus?.protein ?? null,
    },
    {
      label: 'Hidratos de carbono',
      total: `${formatValue('carbs_g', day.carbs_g)} g${pct(day.carbs_pct)}`,
      target: a && g ? `${g.carbs} g · ${factorLabel(a.carbs_pct)} %` : '',
      versus: versus?.carbs ?? null,
    },
    {
      label: 'Gordura',
      total: `${formatValue('fat_g', day.fat_g)} g${pct(day.fat_pct)}`,
      target: a && g ? `${g.fat} g · ${factorLabel(a.fat_pct)} %` : '',
      versus: versus?.fat ?? null,
    },
  ]

  return (
    <details className="card plan-targets" open aria-label="Metas e total do dia">
      <summary>
        <h3>{a ? `Metas do plano · cálculo de ${shortDate(a.assessed_on, true)}` : 'Total do dia'}</h3>
      </summary>
      {assessment === null && (
        <p className="muted">
          Ainda não há cálculos para esta paciente.{' '}
          <a href={patientHref(patientId, 'calculos')} className="link">
            Abrir o separador Cálculos
          </a>
        </p>
      )}
      <div className="table-scroll">
        <table className="needs-macros">
          <thead>
            <tr>
              <th>Energia e macronutrientes</th>
              <th>Total do dia</th>
              {a && (
                <>
                  <th>Meta</th>
                  <th>Diferença</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td>{r.label}</td>
                <td>{r.total}</td>
                {a && (
                  <>
                    <td>{r.target}</td>
                    <td>{r.versus && <span className={`plan-gap gap-${r.versus.gap}`}>{r.versus.text}</span>}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h4 id="plan-micro">Micronutrientes · total do dia</h4>
      <dl className="needs-results" aria-labelledby="plan-micro">
        {MICRONUTRIENTS.map(({ key, label, unit }) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>
              {oneDecimal(micro[key].value)} {unit}
              {micro[key].unknown > 0 && (
                <span className="muted small">
                  {' '}
                  · sem valor em {micro[key].unknown} {micro[key].unknown === 1 ? 'alimento' : 'alimentos'}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {a && (
        <p className="small">
          <a href={patientHref(patientId, 'calculos')} className="link">
            Ver no separador Cálculos
          </a>
        </p>
      )}
    </details>
  )
}
