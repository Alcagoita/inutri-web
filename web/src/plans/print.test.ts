import { INSA_SOURCE } from '../foods/insa'
import type { PlanFood, Sheet } from './model'
import { gramsLabel, longDate, printPlan } from './print'

// Made-up patient, foods and plan only.
const oats: PlanFood = { id: 'f1', name: 'Flocos de aveia', source: 'insa', kcal: 380, protein_g: 13, carbs_g: 60, fat_g: 7, fibre_g: 10, sugars_g: 1, saturated_fat_g: 1.2, calcium_mg: 50 }
const yoghurt: PlanFood = { id: 'f2', name: 'Iogurte natural', source: 'manual', kcal: 60, protein_g: 10, carbs_g: 4, fat_g: 0, fibre_g: 0, sugars_g: 4, saturated_fat_g: null, calcium_mg: 120 }

const sheet = (over: Partial<Sheet> = {}): Sheet => ({
  start_date: '2026-12-01',
  end_date: '2026-12-28',
  medication_weekday: 3,
  note: '  Beber água ao longo do dia.  ',
  meals: [
    { key: 'm1', name: 'Pequeno-almoço', items: [{ key: 'i1', food: oats, grams: '40' }, { key: 'i2', food: yoghurt, grams: '125,5' }] },
    { key: 'm2', name: 'Lanche', items: [{ key: 'i3', food: yoghurt, grams: '' }] },
    { key: 'm3', name: '  ', items: [{ key: 'i4', food: yoghurt, grams: '100' }] },
  ],
  ...over,
})

describe('printPlan', () => {
  it('has the patient, the period, the patient plan per meal, the note, the professional and the date', () => {
    expect(printPlan(sheet(), { name: 'Eva Lopes' }, 'Dra. Teste Exemplo', '2026-12-04')).toEqual({
      title: 'Plano alimentar de Eva Lopes',
      patient: 'Eva Lopes',
      period: '1 dez a 28 dez 2026',
      meals: [
        {
          key: 'm1',
          name: 'Pequeno-almoço',
          time: '',
          lines: ['40 g de flocos de aveia', '125,5 g de iogurte natural'],
          values: '227 kcal · proteína 17,8 g · hidratos 29,0 g · gordura 2,8 g',
        },
        // The patient plan: a meal whose foods have no grams yet still has no text, and is left out.
      ],
      note: 'Beber água ao longo do dia.',
      professional: 'Dra. Teste Exemplo',
      date: '4 de dezembro de 2026',
      source: INSA_SOURCE,
    })
  })

  it('prints the time, the edited text, and the values only when she shows them (INU-82)', () => {
    const p = printPlan(
      sheet({
        meals: [
          { key: 'm1', name: 'Almoço', time: '13:30', patient_text: 'Sopa de legumes\n\n  Um prato de peixe  ', show_nutrition: false, items: [{ key: 'i', food: oats, grams: '40' }] },
          { key: 'm2', name: 'Ceia', time: '22:00', items: [{ key: 'j', food: yoghurt, grams: '125' }] },
        ],
      }),
      { name: 'Eva' },
      null,
      '2026-12-04',
    )
    expect(p.meals).toEqual([
      { key: 'm1', name: 'Almoço', time: '13h30', lines: ['Sopa de legumes', 'Um prato de peixe'], values: null },
      { key: 'm2', name: 'Ceia', time: '22h', lines: ['125 g de iogurte natural'], values: '75 kcal · proteína 12,5 g · hidratos 5,0 g · gordura 0,0 g' },
    ])
    // The INSA food is only in the meal whose values are hidden: no source line.
    expect(p.source).toBeNull()
    expect(JSON.stringify(p)).not.toMatch(/380|Flocos/)
  })

  it('leaves out lines without grams and meals left empty or unnamed', () => {
    expect(printPlan(sheet(), { name: 'Eva Lopes' }, null, '2026-12-04').meals.map((m) => m.name)).toEqual(['Pequeno-almoço'])
  })

  it('shows both years when the plan crosses into a new year', () => {
    expect(printPlan(sheet({ start_date: '2026-12-20', end_date: '2027-01-16' }), { name: 'Eva' }, null, '2026-12-04').period).toBe(
      '20 dez 2026 a 16 jan 2027',
    )
  })

  it('shows the INSA source line only when the plan uses an INSA food, as imported or edited', () => {
    const manual = sheet({ meals: [{ key: 'm', name: 'Ceia', items: [{ key: 'i', food: yoghurt, grams: '100' }] }] })
    expect(printPlan(manual, { name: 'Eva' }, null, '2026-12-04').source).toBeNull()
    const edited = sheet({ meals: [{ key: 'm', name: 'Ceia', items: [{ key: 'i', food: { ...yoghurt, source: 'edited' }, grams: '100' }] }] })
    expect(printPlan(edited, { name: 'Eva' }, null, '2026-12-04').source).toBe(INSA_SOURCE)
  })

  it('works without a note or a professional name', () => {
    const p = printPlan(sheet({ note: '   ' }), { name: 'Eva' }, '  ', '2026-12-04')
    expect(p.note).toBeNull()
    expect(p.professional).toBeNull()
  })

  it('uses only the plan and the name: nothing from the clinical record', () => {
    const p = printPlan(sheet(), { name: 'Eva', birth_date: '1980-01-01', allergies: 'x' } as { name: string }, null, '2026-12-04')
    expect(JSON.stringify(p)).not.toMatch(/1980|allergies|alergia/i)
  })
})

describe('labels', () => {
  it('writes grams and long dates in Portuguese', () => {
    expect(gramsLabel(1250)).toBe('1250 g')
    expect(gramsLabel(12.5)).toBe('12,5 g')
    expect(longDate('2027-01-01')).toBe('1 de janeiro de 2027')
  })
})
