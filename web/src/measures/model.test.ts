import {
  changesFor,
  chartDescription,
  chartGeometry,
  chartSeries,
  emptyMeasureForm,
  formFromRow,
  formatDose,
  formatMeasure,
  professionalRowOn,
  recordRows,
  recordedByLabel,
  shown,
  validateMeasureForm,
  type CheckedForm,
  type Display,
  type DoseRecord,
  type MeasureForm,
  type Measurement,
} from './model'

// Made-up measurements only.
const TODAY = '2026-12-03'
const KG: Display = { fat_mass: 'kg', muscle_mass: 'kg' }
const PCT: Display = { fat_mass: 'percent', muscle_mass: 'percent' }

let n = 0
const m = (measured_on: string, kind: Measurement['kind'], value: number, unit: Measurement['unit'], over: Partial<Measurement> = {}): Measurement => ({
  id: `m${++n}`,
  measured_on,
  kind,
  value,
  unit,
  recorded_by: 'professional',
  status: 'confirmed',
  ...over,
})
const dose = (taken_on: string, dose_mg: number, id = `d${taken_on}`): DoseRecord => ({ id, taken_on, medication: 'semaglutido', dose_mg })

const sept = [m('2026-09-01', 'weight', 80, 'kg'), m('2026-09-01', 'fat_mass', 24, 'kg'), m('2026-09-01', 'muscle_mass', 40, 'percent')]

describe('showing values', () => {
  it('formats kg and % with one decimal, cm without trailing zeros, doses in mg', () => {
    expect(formatMeasure(86, 'kg')).toBe('86,0 kg')
    expect(formatMeasure(94, 'cm')).toBe('94 cm')
    expect(formatMeasure(94.5, 'cm')).toBe('94,5 cm')
    expect(formatMeasure(31.2, 'percent')).toBe('31,2 %')
    expect(formatDose({ dose_mg: 2.5 })).toBe('2,5 mg')
    expect(formatDose({ dose_mg: 0.25 })).toBe('0,25 mg')
  })

  it('converts fat and muscle mass with the weight of the same day', () => {
    expect(shown(sept[1], sept, PCT)).toEqual({ value: 30, unit: 'percent' })
    expect(shown(sept[2], sept, KG)).toEqual({ value: 32, unit: 'kg' })
    expect(shown(sept[1], sept, KG)).toEqual({ value: 24, unit: 'kg' })
  })

  it('without a weight that day, keeps the recorded unit', () => {
    const alone = m('2026-10-01', 'fat_mass', 25, 'kg')
    expect(shown(alone, [...sept, alone], PCT)).toEqual({ value: 25, unit: 'kg' })
  })

  it('a pending weight is not used to convert', () => {
    const w = m('2026-10-01', 'weight', 80, 'kg', { recorded_by: 'patient', status: 'pending' })
    const fat = m('2026-10-01', 'fat_mass', 24, 'kg')
    expect(shown(fat, [w, fat], PCT).unit).toBe('kg')
  })

  it('weight, waist and hip never convert', () => {
    expect(shown(sept[0], sept, PCT)).toEqual({ value: 80, unit: 'kg' })
  })
})

describe('recordRows', () => {
  it('one row per day and per person, newest first, the professional first, with the doses', () => {
    const own = m('2026-11-23', 'weight', 79, 'kg', { recorded_by: 'patient', status: 'pending' })
    const rows = recordRows([...sept, own, m('2026-11-23', 'waist', 90, 'cm')], [dose('2026-09-01', 2.5)])
    expect(rows.map((r) => [r.date, r.recorded_by, r.pending])).toEqual([
      ['2026-11-23', 'professional', false],
      ['2026-11-23', 'patient', true],
      ['2026-09-01', 'professional', false],
    ])
    expect(Object.keys(rows[2].values).sort()).toEqual(['fat_mass', 'muscle_mass', 'weight'])
    expect(rows[2].doses).toHaveLength(1)
  })

  it('names who recorded', () => {
    expect(recordedByLabel({ recorded_by: 'professional', pending: false }, 'Ana Martins')).toBe('Nutricionista')
    expect(recordedByLabel({ recorded_by: 'patient', pending: true }, 'Ana Martins')).toBe('Ana, na app · por confirmar')
    expect(recordedByLabel({ recorded_by: 'patient', pending: false }, 'Ana Martins')).toBe('Ana, na app')
  })

  it('finds the professional’s row on a day', () => {
    const rows = recordRows(sept, [])
    expect(professionalRowOn(rows, '2026-09-01')?.key).toBe(rows[0].key)
    expect(professionalRowOn(rows, '2026-09-02')).toBeNull()
  })
})

describe('the chart', () => {
  const data = [
    m('2026-10-01', 'weight', 78, 'kg'),
    ...sept,
    m('2026-10-15', 'weight', 77, 'kg', { recorded_by: 'patient', status: 'pending' }),
    m('2026-10-20', 'fat_mass', 30, 'percent'),
  ]

  it('shows confirmed values, oldest first, in the unit shown', () => {
    expect(chartSeries('weight', data, KG)).toEqual({
      unit: 'kg',
      points: [
        { date: '2026-09-01', value: 80 },
        { date: '2026-10-01', value: 78 },
      ],
      left_out: 0,
    })
  })

  it('leaves out and counts values it cannot convert', () => {
    // 20 Oct is in % and has no weight that day: it cannot show in kg.
    expect(chartSeries('fat_mass', data, KG)).toEqual({ unit: 'kg', points: [{ date: '2026-09-01', value: 24 }], left_out: 1 })
    expect(chartSeries('fat_mass', data, PCT).points).toEqual([
      { date: '2026-09-01', value: 30 },
      { date: '2026-10-20', value: 30 },
    ])
  })

  it('places points and doses in time, on round ticks', () => {
    const g = chartGeometry(
      [
        { date: '2026-09-01', value: 92.4 },
        { date: '2026-11-16', value: 86.1 },
      ],
      [dose('2026-09-29', 5), dose('2026-09-01', 2.5)],
      'kg',
    )
    expect(g.points[0].x).toBe(52)
    expect(g.points[1].x).toBe(780)
    expect(g.points[0].y).toBeLessThan(g.points[1].y)
    expect(g.ticks.map((t) => t.label)).toEqual(['94 kg', '92', '90', '88', '86'])
    expect(g.doses.map((d) => d.label)).toEqual(['2,5 mg', '5 mg'])
    expect(g.dates.map((d) => d.label)).toEqual(['1 set', '29 set', '16 nov'])
  })

  it('a single point sits in the middle; nothing gives an empty chart', () => {
    const g = chartGeometry([{ date: '2026-09-01', value: 80 }], [], 'kg')
    expect(g.points[0].x).toBe(416)
    expect(chartGeometry([], [], 'kg').points).toEqual([])
  })

  it('describes the chart for screen readers', () => {
    const series = chartSeries('weight', data, KG)
    expect(chartDescription('Peso', series, [dose('2026-09-01', 2.5)])).toBe(
      'Peso: de 80,0 kg a 1 set 2026 para 78,0 kg a 1 out 2026; doses registadas a 1 set',
    )
  })
})

describe('the form', () => {
  const filled = (over: Partial<MeasureForm>): MeasureForm => ({ ...emptyMeasureForm(TODAY, KG), ...over })

  it('reads every value with its unit, and the dose', () => {
    const result = validateMeasureForm(
      filled({ weight: '86,1', waist: '94', fat_mass: '31,2', fat_mass_unit: 'percent', medication: ' semaglutido ', dose_mg: '0,25' }),
      TODAY,
    )
    expect(result).toEqual({
      checked: {
        date: TODAY,
        entries: [
          { kind: 'weight', value: 86.1, unit: 'kg' },
          { kind: 'waist', value: 94, unit: 'cm' },
          { kind: 'fat_mass', value: 31.2, unit: 'percent' },
        ],
        dose: { medication: 'semaglutido', dose_mg: 0.25 },
      },
    })
  })

  it('refuses a future date, bad numbers, more than 100 %, and half a dose', () => {
    const result = validateMeasureForm(
      filled({ date: '2026-12-04', weight: '0', hip: '86,12', muscle_mass: '101', muscle_mass_unit: 'percent', dose_mg: '5' }),
      TODAY,
    )
    expect('errors' in result && Object.keys(result.errors).sort()).toEqual(['date', 'hip', 'medication', 'muscle_mass', 'weight'])
  })

  it('needs at least one value', () => {
    expect(validateMeasureForm(filled({}), TODAY)).toEqual({ errors: { form: 'Escreva pelo menos uma medição ou uma dose.' } })
  })

  it('fills from a row to correct it, with the units recorded', () => {
    const row = recordRows(sept, [dose('2026-09-01', 2.5)])[0]
    expect(formFromRow(row, KG)).toMatchObject({
      date: '2026-09-01',
      weight: '80',
      fat_mass: '24',
      fat_mass_unit: 'kg',
      muscle_mass: '40',
      muscle_mass_unit: 'percent',
      medication: 'semaglutido',
      dose_mg: '2,5',
    })
  })
})

describe('changesFor', () => {
  const checked = (over: Partial<CheckedForm> = {}): CheckedForm => ({
    date: '2026-09-02',
    entries: [
      { kind: 'weight', value: 79.5, unit: 'kg' },
      { kind: 'hip', value: 100, unit: 'cm' },
    ],
    dose: null,
    ...over,
  })

  it('a new record on a new day inserts everything', () => {
    const c = changesFor(null, checked({ dose: { medication: 'tirzepatido', dose_mg: 5 } }), true)
    expect(c.insert).toHaveLength(2)
    expect(c.insert[0]).toEqual({ kind: 'weight', value: 79.5, unit: 'kg', measured_on: '2026-09-02' })
    expect(c.doseInsert).toEqual({ taken_on: '2026-09-02', medication: 'tirzepatido', dose_mg: 5 })
    expect([c.update, c.remove, c.doseRemove]).toEqual([[], [], null])
  })

  it('correcting updates what stays (date included), adds the new and removes the cleared, dose too', () => {
    const row = recordRows(sept, [dose('2026-09-01', 2.5, 'd1')])[0]
    const c = changesFor(row, checked())
    expect(c.update).toEqual([{ id: sept[0].id, measured_on: '2026-09-02', value: 79.5, unit: 'kg' }])
    expect(c.insert).toEqual([{ kind: 'hip', value: 100, unit: 'cm', measured_on: '2026-09-02' }])
    expect(c.remove.sort()).toEqual([sept[1].id, sept[2].id].sort())
    expect(c.doseRemove).toBe('d1')
  })

  it('a new record on a day she already recorded adds to it and removes nothing', () => {
    const row = recordRows(sept, [dose('2026-09-01', 2.5, 'd1')])[0]
    const c = changesFor(row, checked({ date: '2026-09-01', dose: { medication: 'semaglutido', dose_mg: 5 } }), true)
    expect(c.update.map((u) => u.id)).toEqual([sept[0].id])
    expect(c.remove).toEqual([])
    expect(c.doseUpdate).toEqual({ id: 'd1', taken_on: '2026-09-01', medication: 'semaglutido', dose_mg: 5 })
  })
})
