import { shortDate } from '../patients/model'
import { patientHref } from '../patients/summary'
import { compareWithAssessment, factorLabel, listPt, macroGrams, oneDecimal, whole, type Assessment, type Comparison } from '../needs/model'
import {
  FOLLOWED,
  REFERENCES_SOURCE,
  SUGARS_NOTE,
  compareMicro,
  microTargets,
  missingForTargets,
  targetLabel,
  type Person,
} from './microTargets'
import { formatValue, type DayTotals, type Micronutrient, type MicroTotal } from './model'

/**
 * The top of the plan sheet (INU-85): the targets of the last calculation saved in "Cálculos" (energy and
 * macronutrients only) and the plan's day sums next to them with the difference; then the day sums of the
 * micronutrients against their fixed reference values (INU-109).
 * Website only: the printout (PDF) and the app never show it. `assessment` is undefined while loading or without the
 * calculations repository, null when there is no calculation yet.
 */
export function PlanTargets({
  patientId,
  day,
  micro,
  assessment,
  person,
  today,
}: {
  patientId: string
  day: DayTotals
  micro: Record<Micronutrient, MicroTotal>
  assessment: Assessment | null | undefined
  /** Sex and birth date on the clinical record; undefined while loading, null without a record. */
  person: Person | null | undefined
  today: string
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
      <MicroTargets patientId={patientId} kcal={day.kcal} micro={micro} person={person} today={today} />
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

/** The six micronutrients followed: day sum, reference and difference (INU-109). Never red. */
function MicroTargets({
  patientId,
  kcal,
  micro,
  person,
  today,
}: {
  patientId: string
  kcal: number
  micro: Record<Micronutrient, MicroTotal>
  person: Person | null | undefined
  today: string
}) {
  const targets = person === undefined ? null : microTargets(person, kcal, today)
  const missing = person === undefined ? [] : missingForTargets(person, today)
  return (
    <>
      <h4 id="plan-micro">Micronutrientes</h4>
      <div className="table-scroll">
        <table className="needs-macros" aria-labelledby="plan-micro">
          <thead>
            <tr>
              <th>Micronutriente</th>
              <th>Total do dia</th>
              {targets && (
                <>
                  <th>Meta de referência</th>
                  <th>Diferença</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {FOLLOWED.map(({ key, label, unit, sum }) => {
              const total = sum ? micro[sum] : null
              const versus = targets && compareMicro(total, targets[key], unit)
              return (
                <tr key={key}>
                  <td>{label}</td>
                  <td>
                    {total ? (
                      `${oneDecimal(total.value)} ${unit}`
                    ) : (
                      <span className="muted small">sem dados na base de alimentos</span>
                    )}
                    {total !== null && total.unknown > 0 && (
                      <span className="muted small">
                        {' '}
                        · sem valor em {total.unknown} {total.unknown === 1 ? 'alimento' : 'alimentos'}
                      </span>
                    )}
                  </td>
                  {targets && (
                    <>
                      <td>
                        {targetLabel(targets[key], unit)}
                        {key === 'sugars' && <div className="muted small">{SUGARS_NOTE}</div>}
                      </td>
                      <td>{versus && <span className={`plan-gap gap-${versus.gap}`}>{versus.text}</span>}</td>
                    </>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {targets && missing.length > 0 && (
        <p className="small">
          {missing.length > 1 ? 'Faltam' : 'Falta'} {listPt(missing)} na{' '}
          <a href={patientHref(patientId, 'ficha')} className="link">
            ficha clínica
          </a>
          : as metas que dependem disso mostram o valor mais exigente.
        </p>
      )}
      {targets && <p className="muted small">{REFERENCES_SOURCE}</p>}
      {person && !targets && <p className="muted small">Sem metas de micronutrientes: os valores de referência são para adultos (18 anos ou mais).</p>}
    </>
  )
}
