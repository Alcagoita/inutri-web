import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Evolution } from './Evolution'
import type { Display, DoseRecord, MeasureChanges, Measurement } from './model'
import type { MeasureRepository } from './repository'

// Made-up patients and measurements only.
const TODAY = '2026-12-03'
const ana = { id: 'pat1', name: 'Ana Martins', on_glp1: true }
const gil = { id: 'pat3', name: 'Gil Matos', on_glp1: false }

const m = (id: string, measured_on: string, kind: Measurement['kind'], value: number, unit: Measurement['unit'], over: Partial<Measurement> = {}): Measurement => ({
  id,
  measured_on,
  kind,
  value,
  unit,
  recorded_by: 'professional',
  status: 'confirmed',
  ...over,
})

function fakeRepository(measurements: Measurement[] = [], doses: DoseRecord[] = [], display: Display = { fat_mass: 'kg', muscle_mass: 'kg' }) {
  const saved: MeasureChanges[] = []
  const displays: [string, string][] = []
  const repo: MeasureRepository = {
    load: async () => ({ measurements, doses, display }),
    save: async (_id, c) => {
      saved.push(c)
    },
    setDisplay: async (_id, kind, unit) => {
      displays.push([kind, unit])
    },
  }
  return { repo, saved, displays }
}

const history = [
  m('m1', '2026-09-01', 'weight', 92.4, 'kg'),
  m('m2', '2026-09-01', 'fat_mass', 33.6, 'kg'),
  m('m3', '2026-11-16', 'weight', 86.1, 'kg'),
  m('m4', '2026-11-23', 'weight', 86, 'kg', { recorded_by: 'patient', status: 'pending' }),
]
const doses: DoseRecord[] = [{ id: 'd1', taken_on: '2026-09-01', medication: 'semaglutido', dose_mg: 2.5 }]

describe('Evolution', () => {
  it('shows the weight chart with the doses, and the records with who recorded them', async () => {
    const { repo } = fakeRepository(history, doses)
    render(<Evolution patient={ana} repository={repo} today={TODAY} />)

    expect(await screen.findByRole('img', { name: /Peso: de 92,4 kg a 1 set 2026 para 86,1 kg a 16 nov 2026; doses registadas a 1 set/ })).toBeInTheDocument()
    const rows = within(screen.getByRole('table')).getAllByRole('row')
    expect(rows).toHaveLength(4)
    expect(within(rows[1]).getByText('Ana, na app · por confirmar')).toBeInTheDocument()
    expect(within(rows[3]).getByText('2,5 mg · semaglutido')).toBeInTheDocument()
    expect(within(rows[3]).getByText('Nutricionista')).toBeInTheDocument()
    // A patient's entry is confirmed in the reports, not corrected here.
    expect(within(rows[1]).queryByRole('button', { name: /Corrigir/ })).not.toBeInTheDocument()
  })

  it('switches the measure and the kg or % choice, saved for the patient', async () => {
    const user = userEvent.setup()
    const { repo, displays } = fakeRepository(history, doses)
    render(<Evolution patient={ana} repository={repo} today={TODAY} />)

    await user.click(await screen.findByRole('button', { name: 'Massa gorda' }))
    expect(screen.getByRole('img', { name: /Massa gorda: 33,6 kg/ })).toBeInTheDocument()
    await user.click(within(screen.getByRole('group', { name: 'Unidade da massa gorda' })).getByRole('button', { name: '%' }))
    expect(displays).toEqual([['fat_mass', 'percent']])
    // 33.6 kg of 92.4 kg on the same day.
    expect(screen.getByRole('img', { name: /Massa gorda: 36,4 %/ })).toBeInTheDocument()
    expect(screen.getAllByText('36,4 %').length).toBeGreaterThan(0)
  })

  it('records a new measurement and dose, confirmed by the professional', async () => {
    const user = userEvent.setup()
    const { repo, saved } = fakeRepository(history, doses)
    const onSaved = vi.fn()
    render(<Evolution patient={ana} repository={repo} today={TODAY} onSaved={onSaved} />)

    await user.click(await screen.findByRole('button', { name: '+ Registar medição' }))
    expect(screen.getByLabelText('Data')).toHaveValue(TODAY)
    await user.type(screen.getByLabelText('Peso (kg)'), '85,7')
    await user.type(screen.getByLabelText('Perímetro da cintura (cm)'), '93')
    await user.type(screen.getByLabelText('Massa muscular'), '30,1')
    await user.selectOptions(screen.getByLabelText('Unidade da massa muscular'), '%')
    await user.type(screen.getByLabelText('Medicamento GLP-1'), 'semaglutido')
    await user.type(screen.getByLabelText('Dose (mg)'), '5')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(saved[0].insert).toEqual([
      { kind: 'weight', value: 85.7, unit: 'kg', measured_on: TODAY },
      { kind: 'waist', value: 93, unit: 'cm', measured_on: TODAY },
      { kind: 'muscle_mass', value: 30.1, unit: 'percent', measured_on: TODAY },
    ])
    expect(saved[0].doseInsert).toEqual({ taken_on: TODAY, medication: 'semaglutido', dose_mg: 5 })
    expect(await screen.findByText('Registo guardado.')).toBeInTheDocument()
    expect(onSaved).toHaveBeenCalled()
  })

  it('corrects a record of the professional, and refuses moving it onto another of her days', async () => {
    const user = userEvent.setup()
    const { repo, saved } = fakeRepository(history, doses)
    render(<Evolution patient={ana} repository={repo} today={TODAY} />)

    await user.click(await screen.findByRole('button', { name: 'Corrigir o registo de 1 set 2026' }))
    expect(screen.getByLabelText('Peso (kg)')).toHaveValue('92,4')
    expect(screen.getByLabelText('Dose (mg)')).toHaveValue('2,5')
    await user.clear(screen.getByLabelText('Data'))
    await user.type(screen.getByLabelText('Data'), '2026-11-16')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(saved).toHaveLength(0)
    expect(screen.getByText('Já tem um registo a 16 nov 2026. Corrija esse registo.')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Data'))
    await user.type(screen.getByLabelText('Data'), '2026-09-01')
    await user.clear(screen.getByLabelText('Peso (kg)'))
    await user.type(screen.getByLabelText('Peso (kg)'), '92,1')
    await user.clear(screen.getByLabelText('Massa gorda'))
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(saved[0].update).toEqual([{ id: 'm1', measured_on: '2026-09-01', value: 92.1, unit: 'kg' }])
    expect(saved[0].remove).toEqual(['m2'])
    expect(saved[0].doseUpdate).toMatchObject({ id: 'd1', dose_mg: 2.5 })
  })

  it('without GLP-1 and without doses, there are no dose fields; everything works without the app', async () => {
    const user = userEvent.setup()
    const { repo, saved } = fakeRepository()
    render(<Evolution patient={gil} repository={repo} today={TODAY} />)

    expect(await screen.findByText('Ainda sem registos.')).toBeInTheDocument()
    expect(screen.getByText('Ainda sem registos confirmados de peso.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '+ Registar medição' }))
    expect(screen.queryByLabelText('Dose (mg)')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(screen.getByText('Escreva pelo menos uma medição ou uma dose.')).toBeInTheDocument()
    expect(saved).toHaveLength(0)
  })
})
