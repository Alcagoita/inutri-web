import { FOLLOWED, compareMicro, microTargets, missingForTargets, targetLabel, type MicroTarget, type Person } from './microTargets'

// Made-up people only.
const TODAY = '2026-12-13'
const woman = (birth_date: string | null): Person => ({ sex: 'female', birth_date })
const man = (birth_date: string | null): Person => ({ sex: 'male', birth_date })
const unknown = (birth_date: string | null): Person => ({ sex: null, birth_date })

const of = (p: Person | null, kcal = 1800) => {
  const t = microTargets(p, kcal, TODAY)!
  return { calcium: t.calcium.value, iron: t.iron.value }
}

describe('microTargets (INU-109)', () => {
  it('follows six micronutrients; fibre and sodium are the same for every adult', () => {
    expect(FOLLOWED.map((f) => f.label)).toEqual(['Fibra', 'Cálcio', 'Ferro', 'Sódio', 'Açúcares', 'Gordura saturada'])
    for (const p of [woman('1990-01-01'), man('1950-01-01'), null]) {
      const t = microTargets(p, 1800, TODAY)!
      expect(t.fibre).toEqual({ type: 'min', value: 25 })
      expect(t.sodium).toEqual({ type: 'max', value: 2 })
    }
  })

  it('calcium: 1000 mg from 18 to 24, 950 mg from the 25th birthday', () => {
    expect(of(woman('2008-12-13')).calcium).toBe(1000) // 18 today
    expect(of(man('2001-12-14')).calcium).toBe(1000) // 25 tomorrow
    expect(of(woman('2001-12-13')).calcium).toBe(950) // 25 today
  })

  it('iron: 16 mg for women under 50, 11 mg for men and from the 50th birthday', () => {
    expect(of(woman('1976-12-14')).iron).toBe(16) // 50 tomorrow
    expect(of(woman('1976-12-13')).iron).toBe(11) // 50 today
    expect(of(man('1996-01-01')).iron).toBe(11)
  })

  it('without the sex or the birth date, the stricter value stands unless the other settles it', () => {
    expect(of(null)).toEqual({ calcium: 1000, iron: 16 })
    expect(of(woman(null))).toEqual({ calcium: 1000, iron: 16 })
    expect(of(man(null))).toEqual({ calcium: 1000, iron: 11 })
    expect(of(unknown('1990-01-01'))).toEqual({ calcium: 950, iron: 16 })
    expect(of(unknown('1960-01-01'))).toEqual({ calcium: 950, iron: 11 })
  })

  it('says what is missing from the record, only when it changes a target', () => {
    expect(missingForTargets(null, TODAY)).toEqual(['o género', 'a data de nascimento'])
    expect(missingForTargets(man(null), TODAY)).toEqual(['a data de nascimento'])
    expect(missingForTargets(unknown('1990-01-01'), TODAY)).toEqual(['o género'])
    expect(missingForTargets(unknown('1960-01-01'), TODAY)).toEqual([])
    expect(missingForTargets(woman('1990-01-01'), TODAY)).toEqual([])
  })

  it('sugars and saturated fat: 10 % of the plan energy, at 4 and 9 kcal per gram; none without energy', () => {
    const t = microTargets(woman('1990-01-01'), 1800, TODAY)!
    expect(t.sugars).toEqual({ type: 'max', value: 45, energyPct: 10 })
    expect(t.saturated_fat).toEqual({ type: 'max', value: 20, energyPct: 10 })
    expect(microTargets(woman('1990-01-01'), 0, TODAY)!.sugars.value).toBeNull()
  })

  it('has no targets under 18: the references are for adults', () => {
    expect(microTargets(woman('2008-12-14'), 1800, TODAY)).toBeNull()
  })
})

describe('targetLabel and compareMicro (INU-109)', () => {
  const min: MicroTarget = { type: 'min', value: 25 }
  const max: MicroTarget = { type: 'max', value: 2 }
  const share: MicroTarget = { type: 'max', value: 42.5, energyPct: 10 }
  const total = (value: number) => ({ value, unknown: 0 })

  it('writes the target in Portuguese', () => {
    expect(targetLabel(min, 'g')).toBe('mínimo 25 g')
    expect(targetLabel(max, 'g')).toBe('máximo 2 g')
    expect(targetLabel(share, 'g')).toBe('menos de 42,5 g · 10 % da energia do plano')
    expect(targetLabel({ ...share, value: null }, 'g')).toBe('menos de 10 % da energia do plano')
  })

  it('a minimum: what is still missing, or by how much it is met', () => {
    expect(compareMicro(total(20), min, 'g')).toEqual({ gap: 'below', text: 'faltam 5 g' })
    expect(compareMicro(total(25), min, 'g')).toEqual({ gap: 'on', text: 'no mínimo' })
    expect(compareMicro(total(27.5), min, 'g')).toEqual({ gap: 'on', text: 'acima do mínimo em 2,5 g' })
  })

  it('a maximum: above it, at it, or under it', () => {
    expect(compareMicro(total(2.3), max, 'g')).toEqual({ gap: 'above', text: 'acima do máximo em 0,3 g' })
    expect(compareMicro(total(2), max, 'g')).toEqual({ gap: 'on', text: 'no máximo' })
    expect(compareMicro(total(1.5), max, 'g')).toEqual({ gap: 'on', text: 'abaixo do máximo em 0,5 g' })
    // "Menos de 10 %": the share itself is not below it.
    expect(compareMicro(total(42.5), share, 'g')).toEqual({ gap: 'above', text: 'no máximo' })
  })

  it('has no difference without a sum or without a target', () => {
    expect(compareMicro(null, min, 'mg')).toBeNull()
    expect(compareMicro(total(5), { ...share, value: null }, 'g')).toBeNull()
  })
})
