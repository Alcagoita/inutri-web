import { INSA_SOURCE } from '../foods/insa'
import type { PlanFood, Sheet } from './model'
import { contactLine, footerLine, gramsLabel, longDate, mealIcon, printPlan } from './print'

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

const signer = { name: 'Dra. Teste Exemplo', license_number: '0000N', phone: '910 000 000', email: 'teste@example.com' }

describe('printPlan', () => {
  it('has the cover, the patient plan per meal, the note, the signature and the footer', () => {
    expect(printPlan(sheet(), { name: ' Eva Lopes ', next_consult_date: '2027-01-15' }, signer, '2026-12-04')).toEqual({
      patient: 'Eva Lopes',
      date: '4 de dezembro de 2026',
      nextConsult: '15 de janeiro de 2027',
      meals: [
        {
          key: 'm1',
          name: 'Pequeno-almoço',
          time: '',
          icon: 'sun',
          lines: ['40 g de flocos de aveia', '125,5 g de iogurte natural'],
          values: '227 kcal · proteína 17,8 g · hidratos 29,0 g · gordura 2,8 g',
        },
        // The patient plan: a meal whose foods have no grams yet still has no text, and is left out.
      ],
      note: 'Beber água ao longo do dia.',
      signature: 'Dra. Teste Exemplo',
      contacts: 'Cédula profissional 0000N · 910 000 000 · teste@example.com',
      footer: 'Dra. Teste Exemplo · Cédula profissional 0000N · 910 000 000 · teste@example.com',
      source: INSA_SOURCE,
    })
  })

  it('shows the next consult only when one is booked from today on', () => {
    const on = (next: string | null | undefined) => printPlan(sheet(), { name: 'Eva', next_consult_date: next }, null, '2026-12-04').nextConsult
    expect(on('2026-12-04')).toBe('4 de dezembro de 2026')
    expect(on('2026-12-03')).toBeNull()
    expect(on(null)).toBeNull()
    expect(on(undefined)).toBeNull()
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
      signer,
      '2026-12-04',
    )
    expect(p.meals).toEqual([
      { key: 'm1', name: 'Almoço', time: '13h30', icon: 'plate', lines: ['Sopa de legumes', 'Um prato de peixe'], values: null },
      { key: 'm2', name: 'Ceia', time: '22h', icon: 'cutlery', lines: ['125 g de iogurte natural'], values: '75 kcal · proteína 12,5 g · hidratos 5,0 g · gordura 0,0 g' },
    ])
    // The INSA food is only in the meal whose values are hidden: no source line.
    expect(p.source).toBeNull()
    expect(JSON.stringify(p)).not.toMatch(/380|Flocos/)
  })

  it('leaves out lines without grams and meals left empty or unnamed', () => {
    expect(printPlan(sheet(), { name: 'Eva Lopes' }, null, '2026-12-04').meals.map((m) => m.name)).toEqual(['Pequeno-almoço'])
  })

  it('shows the INSA source line only when the plan uses an INSA food, as imported or edited', () => {
    const manual = sheet({ meals: [{ key: 'm', name: 'Ceia', items: [{ key: 'i', food: yoghurt, grams: '100' }] }] })
    expect(printPlan(manual, { name: 'Eva' }, null, '2026-12-04').source).toBeNull()
    const edited = sheet({ meals: [{ key: 'm', name: 'Ceia', items: [{ key: 'i', food: { ...yoghurt, source: 'edited' }, grams: '100' }] }] })
    expect(printPlan(edited, { name: 'Eva' }, null, '2026-12-04').source).toBe(INSA_SOURCE)
  })

  it('works without a note, a name or contacts', () => {
    const p = printPlan(sheet({ note: '   ' }), { name: 'Eva' }, { name: '  ', license_number: ' ', phone: null }, '2026-12-04')
    expect(p.note).toBeNull()
    expect(p.signature).toBeNull()
    expect(p.contacts).toBeNull()
    expect(p.footer).toBe('Nutricionista')
    expect(printPlan(sheet(), { name: 'Eva' }, null, '2026-12-04').footer).toBe('Nutricionista')
  })

  it('uses only the plan and the name: nothing from the clinical record', () => {
    const p = printPlan(sheet(), { name: 'Eva', birth_date: '1980-01-01', allergies: 'x', weight_kg: 92.4 } as { name: string }, signer, '2026-12-04')
    expect(JSON.stringify(p)).not.toMatch(/1980|allergies|alergia|92[,.]4/i)
    // Nor values per food: only the meal's totals.
    expect(JSON.stringify(p)).not.toMatch(/380 kcal|60 kcal/)
  })
})

describe('mealIcon', () => {
  it.each([
    ['Pequeno-almoço', 'sun'],
    ['pequeno almoco', 'sun'],
    ['Meio da manhã', 'apple'],
    ['Lanche da manhã', 'apple'],
    ['Almoço', 'plate'],
    ['ALMOÇO', 'plate'],
    ['Lanche', 'cookie'],
    ['Lanche da tarde', 'cookie'],
    [' Jantar ', 'moon'],
    ['Almoc\u0327o', 'plate'],
  ])('%s: %s', (name, icon) => {
    expect(mealIcon(name)).toBe(icon)
  })

  it('uses the cutlery for any other name', () => {
    for (const name of ['Ceia', 'Pré-treino', 'Refeição 1', '']) expect(mealIcon(name)).toBe('cutlery')
  })
})

describe('contactLine', () => {
  it('has only what she filled in, without her name', () => {
    expect(contactLine({ name: 'Dra. Teste', phone: ' 910 000 000 ' })).toBe('910 000 000')
    expect(contactLine({ name: 'Dra. Teste' })).toBeNull()
    expect(contactLine(null)).toBeNull()
  })
})

describe('footerLine', () => {
  it('leaves out the contacts she has not filled in', () => {
    expect(footerLine({ name: 'Dra. Teste', phone: '910 000 000' })).toBe('Dra. Teste · 910 000 000')
    expect(footerLine({ name: null, license_number: '0000N', email: 'teste@example.com' })).toBe(
      'Nutricionista · Cédula profissional 0000N · teste@example.com',
    )
  })
})

describe('labels', () => {
  it('writes grams and long dates in Portuguese', () => {
    expect(gramsLabel(1250)).toBe('1250 g')
    expect(gramsLabel(12.5)).toBe('12,5 g')
    expect(longDate('2027-01-01')).toBe('1 de janeiro de 2027')
  })
})
