import {
  appointmentForm,
  appointmentsOn,
  consultsHref,
  durationLabel,
  findOverlap,
  lisbonInstant,
  lisbonParts,
  locationLabel,
  priceLabel,
  stepDate,
  validateAppointment,
  validateConsultType,
  validateLocation,
  viewDays,
  viewRange,
  viewTitle,
  weekStart,
  type Appointment,
  type ConsultType,
  type Location,
} from './model'

// Made-up data only.
const first: ConsultType = { id: 't1', name: 'Primeira consulta', duration_minutes: 60, price_eur: 60, active: true }
const follow: ConsultType = { id: 't2', name: 'Seguimento', duration_minutes: 30, price_eur: 40, active: true }
const old: ConsultType = { id: 't3', name: 'Antiga', duration_minutes: 45, price_eur: null, active: false }
const office: Location = { id: 'l1', kind: 'in_person', name: 'Consultório Exemplo', address: 'Rua Inventada 1, Lisboa', meeting_url: null, active: true }
const online: Location = { id: 'l2', kind: 'online', name: 'Videochamada', address: null, meeting_url: 'https://video.example/sala', active: true }

function appt(over: Partial<Appointment>): Appointment {
  return {
    id: 'a1',
    patient_id: 'p1',
    consult_type_id: 't1',
    location_id: 'l1',
    starts_at: '2026-12-14T10:00:00.000Z',
    ends_at: '2026-12-14T11:00:00.000Z',
    price_eur: 60,
    status: 'confirmed',
    ...over,
  }
}

describe('Lisbon times', () => {
  it('turns a Lisbon date and time into an instant, in winter and in summer time', () => {
    expect(lisbonInstant('2026-12-14', '10:00')).toBe('2026-12-14T10:00:00.000Z')
    expect(lisbonInstant('2027-07-15', '10:00')).toBe('2027-07-15T09:00:00.000Z')
    expect(lisbonInstant('2027-03-28', '09:30')).toBe('2027-03-28T08:30:00.000Z')
  })

  it('reads the Lisbon date and time of an instant', () => {
    expect(lisbonParts('2027-07-15T23:30:00Z')).toEqual({ date: '2027-07-16', time: '00:30' })
    expect(lisbonParts('2026-12-14T10:05:00Z')).toEqual({ date: '2026-12-14', time: '10:05' })
  })
})

describe('views', () => {
  it('shows one day, or Monday to Sunday', () => {
    expect(viewDays('dia', '2026-12-16')).toEqual(['2026-12-16'])
    expect(weekStart('2026-12-20')).toBe('2026-12-14')
    expect(viewDays('semana', '2026-12-16')).toEqual([
      '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20',
    ])
  })

  it('reads the database from the first midnight to the midnight after the last day', () => {
    expect(viewRange('dia', '2026-12-14')).toEqual({ from: '2026-12-14T00:00:00.000Z', to: '2026-12-15T00:00:00.000Z' })
    expect(viewRange('semana', '2027-07-15')).toEqual({ from: '2027-07-11T23:00:00.000Z', to: '2027-07-18T23:00:00.000Z' })
  })

  it('moves by one day or one week, and titles the view', () => {
    expect(stepDate('dia', '2026-12-31', 1)).toBe('2027-01-01')
    expect(stepDate('semana', '2026-12-14', -1)).toBe('2026-12-07')
    expect(viewTitle('dia', '2026-12-14')).toBe('segunda-feira, 14 de dezembro')
    expect(viewTitle('semana', '2026-12-16')).toBe('14 – 20 de dezembro')
    expect(viewTitle('semana', '2026-12-30')).toBe('28 de dezembro – 3 de janeiro')
  })
})

describe('labels', () => {
  it('writes the duration, the informative price and the location', () => {
    expect(durationLabel(45)).toBe('45 min')
    expect(durationLabel(60)).toBe('1 h')
    expect(durationLabel(90)).toBe('1 h 30 min')
    expect(priceLabel(null)).toBe('Sem preço')
    expect(priceLabel(45.5)).toMatch(/^45,50\s€$/)
    expect(locationLabel(office)).toBe('Consultório Exemplo · Rua Inventada 1, Lisboa')
    expect(locationLabel(online)).toBe('Online')
  })

  it("links a booking to the patient's consults (her page until the Consultas tab exists)", () => {
    expect(consultsHref('p1')).toMatch(/^#\/pacientes\/p1(\/consultas)?$/)
  })
})

describe('overlaps', () => {
  const list = [
    appt({}),
    appt({ id: 'a2', starts_at: '2026-12-14T14:00:00.000Z', ends_at: '2026-12-14T14:30:00.000Z', status: 'cancelled' }),
    appt({ id: 'a3', starts_at: '2026-12-14T09:00:00.000Z', ends_at: '2026-12-14T09:30:00.000Z', status: 'requested' }),
  ]

  it('finds requested or confirmed appointments that share time; touching ends are fine', () => {
    expect(findOverlap(list, '2026-12-14T10:30:00.000Z', '2026-12-14T11:30:00.000Z')?.id).toBe('a1')
    expect(findOverlap(list, '2026-12-14T09:15:00.000Z', '2026-12-14T09:45:00.000Z')?.id).toBe('a3')
    expect(findOverlap(list, '2026-12-14T11:00:00.000Z', '2026-12-14T12:00:00.000Z')).toBeNull()
    expect(findOverlap(list, '2026-12-14T14:00:00.000Z', '2026-12-14T14:30:00.000Z')).toBeNull()
    expect(findOverlap(list, '2026-12-14T10:30:00.000Z', '2026-12-14T11:30:00.000Z', 'a1')).toBeNull()
  })

  it('lists the day without cancelled ones, earliest first', () => {
    expect(appointmentsOn(list, '2026-12-14').map((a) => a.id)).toEqual(['a3', 'a1'])
    expect(appointmentsOn(list, '2026-12-15')).toEqual([])
  })
})

describe('consult types and locations', () => {
  it('checks the name, the duration in minutes and an optional price', () => {
    expect(validateConsultType({ name: ' Seguimento ', duration: '30', price: '45,50' })).toEqual({
      draft: { name: 'Seguimento', duration_minutes: 30, price_eur: 45.5 },
    })
    expect(validateConsultType({ name: 'Seguimento', duration: '30', price: '' })).toEqual({
      draft: { name: 'Seguimento', duration_minutes: 30, price_eur: null },
    })
    const bad = validateConsultType({ name: '', duration: '0', price: 'quarenta' })
    expect('errors' in bad && Object.keys(bad.errors).sort()).toEqual(['duration', 'name', 'price'])
    const half = validateConsultType({ name: 'X', duration: '30,5', price: '1,234' })
    expect('errors' in half && Object.keys(half.errors).sort()).toEqual(['duration', 'price'])
  })

  it('asks the address in person and a pasted https link online', () => {
    expect(validateLocation({ kind: 'in_person', name: 'Consultório', address: 'Rua Inventada 1', meeting_url: 'https://x.example' })).toEqual({
      draft: { kind: 'in_person', name: 'Consultório', address: 'Rua Inventada 1', meeting_url: null },
    })
    expect(validateLocation({ kind: 'online', name: 'Video', address: 'Rua', meeting_url: ' https://video.example/sala ' })).toEqual({
      draft: { kind: 'online', name: 'Video', address: null, meeting_url: 'https://video.example/sala' },
    })
    const noAddress = validateLocation({ kind: 'in_person', name: 'C', address: ' ', meeting_url: '' })
    expect('errors' in noAddress && noAddress.errors.address).toBe('Escreva a morada.')
    const http = validateLocation({ kind: 'online', name: 'V', address: '', meeting_url: 'http://video.example' })
    expect('errors' in http && http.errors.meeting_url).toMatch(/https:\/\//)
  })
})

describe('booking by hand', () => {
  const context = { types: [first, follow, old], locations: [office, online], appointments: [appt({})] }

  it('starts with the first active type and location, at the shown day', () => {
    expect(appointmentForm('2026-12-15', [old, follow], [office], undefined)).toEqual({
      patient_id: '', consult_type_id: 't2', location_id: 'l1', date: '2026-12-15', time: '09:00',
    })
    expect(appointmentForm('2026-12-15', [first], [office], appt({}))).toMatchObject({ date: '2026-12-14', time: '10:00', patient_id: 'p1' })
  })

  it("ends after the type's duration and copies its price", () => {
    const r = validateAppointment({ patient_id: 'p2', consult_type_id: 't2', location_id: 'l2', date: '2026-12-14', time: '11:00' }, context)
    expect(r).toEqual({
      draft: { patient_id: 'p2', consult_type_id: 't2', location_id: 'l2', starts_at: '2026-12-14T11:00:00.000Z', ends_at: '2026-12-14T11:30:00.000Z', price_eur: 40 },
    })
  })

  it('refuses an overlap and says which consult is in the way', () => {
    const r = validateAppointment({ patient_id: 'p2', consult_type_id: 't2', location_id: 'l1', date: '2026-12-14', time: '10:45' }, context)
    expect(r).toEqual({ errors: { time: 'Já tem uma consulta das 10:00 às 11:00. Escolha outra hora.' } })
  })

  it('asks for every field and refuses archived types for a new booking', () => {
    const r = validateAppointment({ patient_id: '', consult_type_id: 't3', location_id: '', date: '', time: '9h' }, context)
    expect('errors' in r && Object.keys(r.errors).sort()).toEqual(['consult_type_id', 'date', 'location_id', 'patient_id', 'time'])
  })

  it('moves a booking over its own time and keeps its price unless the type changes', () => {
    const editing = appt({ price_eur: 55 })
    const same = validateAppointment({ patient_id: 'p1', consult_type_id: 't1', location_id: 'l1', date: '2026-12-14', time: '10:30' }, { ...context, editing })
    expect('draft' in same && same.draft).toMatchObject({ starts_at: '2026-12-14T10:30:00.000Z', price_eur: 55 })
    const other = validateAppointment({ patient_id: 'p1', consult_type_id: 't2', location_id: 'l1', date: '2026-12-14', time: '10:30' }, { ...context, editing })
    expect('draft' in other && other.draft.price_eur).toBe(40)
    // An archived type stays valid for the booking that already uses it.
    const archived = validateAppointment(
      { patient_id: 'p1', consult_type_id: 't3', location_id: 'l1', date: '2026-12-15', time: '10:00' },
      { ...context, editing: appt({ consult_type_id: 't3' }) },
    )
    expect('draft' in archived).toBe(true)
  })
})
