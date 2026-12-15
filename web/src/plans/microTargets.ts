// Micronutrient targets at the top of the plan sheet (INU-109, decided by Inês Nascimento on 13 December 2026,
// docs/decisoes.md in inutri): fixed reference values for adults, the same for every patient except where the
// reference depends on sex or age. Only for the professional, on the website: never on the patient plan, the app or
// the PDF. Pure rules, so they can be tested without a server. Made-up data only in tests.
import { age, type ClinicalRecord, type Sex } from '../clinical/model'
import type { Gap } from '../needs/model'
import { round1 } from '../needs/model'
import type { Micronutrient, MicroTotal } from './model'

/** What the references depend on, from the clinical record. */
export type Person = Pick<ClinicalRecord, 'sex' | 'birth_date'>

/**
 * The reference values, in one place: change them here. Sources: EFSA dietary reference values (fibre, calcium,
 * iron, sodium) and the WHO guidelines (sugars, saturated fat). EFSA splits the iron reference of women by
 * menopause; the decision uses 50 years of age instead.
 */
export const REFERENCES = {
  /** The references are for adults. */
  adultFrom: 18,
  fibre_g: 25,
  calcium_mg: { under25: 1000, from25: 950 },
  iron_mg: { womenUnder50: 16, others: 11 },
  sodium_g: 2,
  /** Less than this share of the plan's energy. */
  sugars_pct: 10,
  saturated_fat_pct: 10,
} as const

export const REFERENCES_SOURCE = 'Valores de referência para adultos: EFSA (fibra, cálcio, ferro e sódio) e OMS (açúcares e gordura saturada).'
export const SUGARS_NOTE = 'A soma é de açúcares totais; a referência da OMS é para açúcares livres.'

/**
 * The six micronutrients followed, in the order of the decision. `sum` is where the day sum comes from; the food
 * base keeps no iron and no sodium, so those two have a target but no sum yet (null), never 0.
 */
export const FOLLOWED = [
  { key: 'fibre', label: 'Fibra', unit: 'g', sum: 'fibre_g' },
  { key: 'calcium', label: 'Cálcio', unit: 'mg', sum: 'calcium_mg' },
  { key: 'iron', label: 'Ferro', unit: 'mg', sum: null },
  { key: 'sodium', label: 'Sódio', unit: 'g', sum: null },
  { key: 'sugars', label: 'Açúcares', unit: 'g', sum: 'sugars_g' },
  { key: 'saturated_fat', label: 'Gordura saturada', unit: 'g', sum: 'saturated_fat_g' },
] as const satisfies readonly { key: string; label: string; unit: 'g' | 'mg'; sum: Micronutrient | null }[]

export type Followed = (typeof FOLLOWED)[number]['key']

export interface MicroTarget {
  type: 'min' | 'max'
  /** In the nutrient's unit; null when it depends on the plan's energy and the plan has none yet. */
  value: number | null
  /** The share of the plan's energy the target comes from. */
  energyPct?: number
}

const UP_TO_ONE = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 })
const number = (n: number) => UP_TO_ONE.format(n)

function calcium(years: number | null): number {
  const { under25, from25 } = REFERENCES.calcium_mg
  if (years === null) return Math.max(under25, from25)
  return years < 25 ? under25 : from25
}

function iron(sex: Sex | null, years: number | null): number {
  const { womenUnder50, others } = REFERENCES.iron_mg
  // Without the sex or the age the stricter value stands, unless the other one alone already settles it.
  return sex === 'male' || (years !== null && years >= 50) ? others : womenUnder50
}

/** The six targets for a person and the plan's energy that day; null under 18, as the references are for adults. */
export function microTargets(person: Person | null, kcal: number, today: string): Record<Followed, MicroTarget> | null {
  const years = age(person?.birth_date ?? null, today)
  if (years !== null && years < REFERENCES.adultFrom) return null
  const share = (pct: number, kcalPerGram: number): MicroTarget => ({
    type: 'max',
    value: kcal > 0 ? round1((kcal * pct) / 100 / kcalPerGram) : null,
    energyPct: pct,
  })
  return {
    fibre: { type: 'min', value: REFERENCES.fibre_g },
    calcium: { type: 'min', value: calcium(years) },
    iron: { type: 'min', value: iron(person?.sex ?? null, years) },
    sodium: { type: 'max', value: REFERENCES.sodium_g },
    sugars: share(REFERENCES.sugars_pct, 4),
    saturated_fat: share(REFERENCES.saturated_fat_pct, 9),
  }
}

/**
 * What the clinical record still needs for the exact calcium and iron references, in the order shown. The sex only
 * counts when it changes the iron: from 50 years of age it does not.
 */
export function missingForTargets(person: Person | null, today: string): string[] {
  const years = age(person?.birth_date ?? null, today)
  const missing: string[] = []
  if (!person?.sex && (years === null || years < 50)) missing.push('o género')
  if (years === null) missing.push('a data de nascimento')
  return missing
}

/** "mínimo 25 g", "máximo 2 g", "menos de 42,5 g · 10 % da energia do plano". */
export function targetLabel(target: MicroTarget, unit: string): string {
  if (target.energyPct !== undefined) {
    const share = `${number(target.energyPct)} % da energia do plano`
    return target.value === null ? `menos de ${share}` : `menos de ${number(target.value)} ${unit} · ${share}`
  }
  return `${target.type === 'min' ? 'mínimo' : 'máximo'} ${number(target.value ?? 0)} ${unit}`
}

/**
 * The day sum against the target, on the values as shown (one decimal): "faltam 5 g", "acima do máximo em 0,3 g".
 * `gap` is "on" whenever the target is met. Null without a sum or a target.
 */
export function compareMicro(total: MicroTotal | null, target: MicroTarget, unit: string): { gap: Gap; text: string } | null {
  if (total === null || target.value === null) return null
  const difference = round1(round1(total.value) - target.value)
  const size = `${number(Math.abs(difference))} ${unit}`
  if (target.type === 'min') {
    if (difference < 0) return { gap: 'below', text: `faltam ${size}` }
    return { gap: 'on', text: difference > 0 ? `acima do mínimo em ${size}` : 'no mínimo' }
  }
  if (difference > 0) return { gap: 'above', text: `acima do máximo em ${size}` }
  // "Less than 10 %": reaching the share exactly is not below it yet.
  if (difference === 0) return { gap: target.energyPct === undefined ? 'on' : 'above', text: 'no máximo' }
  return { gap: 'on', text: `abaixo do máximo em ${size}` }
}
