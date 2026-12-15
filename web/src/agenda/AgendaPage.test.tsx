import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AgendaPage } from './AgendaPage'
import { AgendaSettings } from './AgendaSettings'
import type { AgendaData, AgendaRepository } from './repository'
import type { Appointment, AppointmentDraft } from './model'
import { readSection } from '../Routes'

// Made-up data only.
function sample(): AgendaData {
  return {
    types: [
      { id: 't1', name: 'Primeira consulta', duration_minutes: 60, price_eur: 60, active: true },
      { id: 't2', name: 'Seguimento', duration_minutes: 30, price_eur: 40, active: true },
    ],
    locations: [
      { id: 'l1', kind: 'in_person', name: 'Consultório Exemplo', address: 'Rua Inventada 1, Lisboa', meeting_url: null, active: true },
      { id: 'l2', kind: 'online', name: 'Videochamada', address: null, meeting_url: 'https://video.example/sala', active: true },
    ],
    patients: [
      { id: 'p1', name: 'Ana Exemplo', status: 'active' },
      { id: 'p2', name: 'Rita Teste', status: 'no_app' },
    ],
    appointments: [
      {
        id: 'a1', patient_id: 'p1', consult_type_id: 't1', location_id: 'l1',
        starts_at: '2026-12-14T10:00:00.000Z', ends_at: '2026-12-14T11:00:00.000Z', price_eur: 60, status: 'confirmed',
      },
      {
        id: 'a2', patient_id: 'p2', consult_type_id: 't2', location_id: 'l2',
        starts_at: '2026-12-16T15:00:00.000Z', ends_at: '2026-12-16T15:30:00.000Z', price_eur: 40, status: 'confirmed',
      },
    ],
    requests: [],
  }
}

function fakeRepository(data: AgendaData = sample()) {
  let next = 10
  const toAppointment = (d: AppointmentDraft, id: string): Appointment => ({ ...d, id, status: 'confirmed' })
  const repo: AgendaRepository = {
    load: vi.fn(async (from: string, to: string) => ({
      ...data,
      appointments: data.appointments.filter((a) => a.starts_at >= from && a.starts_at < to),
    })),
    settings: vi.fn(async () => ({ types: data.types, locations: data.locations })),
    saveType: vi.fn(async (d, id) => {
      data.types = id ? data.types.map((t) => (t.id === id ? { ...t, ...d } : t)) : [...data.types, { ...d, id: `t${next++}`, active: true }]
    }),
    setTypeActive: vi.fn(async (id, active) => {
      data.types = data.types.map((t) => (t.id === id ? { ...t, active } : t))
    }),
    saveLocation: vi.fn(async (d, id) => {
      data.locations = id ? data.locations.map((l) => (l.id === id ? { ...l, ...d } : l)) : [...data.locations, { ...d, id: `l${next++}`, active: true }]
    }),
    setLocationActive: vi.fn(async (id, active) => {
      data.locations = data.locations.map((l) => (l.id === id ? { ...l, active } : l))
    }),
    book: vi.fn(async (d) => {
      data.appointments = [...data.appointments, toAppointment(d, `a${next++}`)]
    }),
    move: vi.fn(async (id, d) => {
      data.appointments = data.appointments.map((a) => (a.id === id ? { ...a, ...d, patient_id: a.patient_id } : a))
    }),
    cancel: vi.fn(async (id) => {
      data.appointments = data.appointments.map((a) => (a.id === id ? { ...a, status: 'cancelled' as const } : a))
    }),
    periods: vi.fn(async () => []),
    savePeriod: vi.fn(async () => {}),
    removePeriod: vi.fn(async () => {}),
    decide: vi.fn(async (id, decision) => {
      data.requests = data.requests.filter((a) => a.id !== id)
      data.appointments = data.appointments.map((a) => (a.id === id ? { ...a, status: decision } : a))
      return { emailSent: true }
    }),
    waitlist: vi.fn(async () => ({ types: data.types, locations: data.locations, patients: data.patients, entries: [] })),
    freeSlots: vi.fn(async () => []),
    offerTime: vi.fn(async () => ({ emailQueued: true })),
  }
  return repo
}

const TODAY = '2026-12-14'

describe('AgendaPage', () => {
  it("shows the day by default, with the time, patient, type, duration, price and location", async () => {
    render(<AgendaPage repository={fakeRepository()} today={TODAY} />)
    const card = await screen.findByRole('listitem', { name: '10:00 Ana Exemplo' })
    expect(within(card).getByText('10:00–11:00')).toBeInTheDocument()
    expect(within(card).getByText(/Primeira consulta · 1 h · 60,00\s€/)).toBeInTheDocument()
    expect(within(card).getByText('Consultório Exemplo · Rua Inventada 1, Lisboa')).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'Notas e objetivos' })).toHaveAttribute('href', expect.stringMatching(/^#\/pacientes\/p1/))
    expect(screen.getByText('segunda-feira, 14 de dezembro')).toBeInTheDocument()
    expect(screen.queryByText('Rita Teste')).not.toBeInTheDocument()
  })

  it('shows the week, with "Online" and the pasted link', async () => {
    render(<AgendaPage repository={fakeRepository()} today={TODAY} />)
    await screen.findByText('Ana Exemplo')
    await userEvent.click(screen.getByRole('button', { name: 'Semana' }))
    const card = await screen.findByRole('listitem', { name: '15:00 Rita Teste' })
    expect(within(card).getByText(/Sem app/)).toBeInTheDocument()
    expect(within(card).getByText(/^Online/)).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'Abrir a sala' })).toHaveAttribute('href', 'https://video.example/sala')
    expect(screen.getByRole('region', { name: 'quarta-feira, 16 de dezembro' })).toBeInTheDocument()
  })

  it('books by hand for a patient without the app, and refuses an overlap', async () => {
    const repo = fakeRepository()
    render(<AgendaPage repository={repo} today={TODAY} />)
    await screen.findByText('Ana Exemplo')
    await userEvent.click(screen.getByRole('button', { name: 'Marcar consulta' }))
    const form = screen.getByRole('form', { name: 'Marcar consulta' })
    await userEvent.selectOptions(within(form).getByLabelText('Paciente'), 'p2')
    await userEvent.selectOptions(within(form).getByLabelText('Tipo de consulta'), 't2')
    const time = within(form).getByLabelText('Hora')
    await userEvent.clear(time)
    await userEvent.type(time, '10:30')
    await userEvent.click(within(form).getByRole('button', { name: 'Marcar' }))
    expect(within(form).getByText('Já tem uma consulta das 10:00 às 11:00. Escolha outra hora.')).toBeInTheDocument()
    expect(repo.book).not.toHaveBeenCalled()

    await userEvent.clear(time)
    await userEvent.type(time, '11:00')
    await userEvent.click(within(form).getByRole('button', { name: 'Marcar' }))
    expect(repo.book).toHaveBeenCalledWith({
      patient_id: 'p2', consult_type_id: 't2', location_id: 'l1',
      starts_at: '2026-12-14T11:00:00.000Z', ends_at: '2026-12-14T11:30:00.000Z', price_eur: 40,
    })
    expect(await screen.findByRole('listitem', { name: '11:00 Rita Teste' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Consulta marcada para segunda-feira, 14 de dezembro, às 11:00.')
  })

  it('changes the time of a booking without changing the patient, and cancels after a question', async () => {
    const repo = fakeRepository()
    render(<AgendaPage repository={repo} today={TODAY} />)
    const card = await screen.findByRole('listitem', { name: '10:00 Ana Exemplo' })
    await userEvent.click(within(card).getByRole('button', { name: 'Mudar' }))
    const form = screen.getByRole('form', { name: 'Mudar consulta' })
    expect(within(form).getByLabelText('Paciente')).toBeDisabled()
    const time = within(form).getByLabelText('Hora')
    await userEvent.clear(time)
    await userEvent.type(time, '10:30')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar a mudança' }))
    expect(repo.move).toHaveBeenCalledWith('a1', expect.objectContaining({ starts_at: '2026-12-14T10:30:00.000Z', price_eur: 60 }))

    const moved = await screen.findByRole('listitem', { name: '10:30 Ana Exemplo' })
    await userEvent.click(within(moved).getByRole('button', { name: 'Desmarcar' }))
    expect(within(moved).getByText(/Desmarcar esta consulta\?/)).toBeInTheDocument()
    await userEvent.click(within(moved).getByRole('button', { name: 'Sim, desmarcar' }))
    expect(repo.cancel).toHaveBeenCalledWith('a1')
    expect(await screen.findByText('Sem consultas.')).toBeInTheDocument()
  })

  it('asks for a type and a location before the first booking', async () => {
    render(<AgendaPage repository={fakeRepository({ ...sample(), types: [], appointments: [] })} today={TODAY} />)
    expect(await screen.findByText(/crie primeiro um tipo de consulta e um local/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Marcar consulta' })).toBeDisabled()
  })
})

describe('requests from the app (INU-96)', () => {
  it('lists a request to approve, also in the agenda, and declines it with a message', async () => {
    const data = sample()
    const request: Appointment = {
      id: 'r1', patient_id: 'p1', consult_type_id: 't2', location_id: 'l1',
      starts_at: '2026-12-14T14:00:00.000Z', ends_at: '2026-12-14T14:30:00.000Z', price_eur: 40, status: 'requested',
    }
    data.appointments.push(request)
    data.requests = [request]
    const repo = fakeRepository(data)
    render(<AgendaPage repository={repo} today={TODAY} />)
    const list = await screen.findByRole('region', { name: 'Pedidos por aprovar' })
    expect(within(list).getByText('Pedidos por aprovar (1)')).toBeInTheDocument()
    expect(within(screen.getByRole('listitem', { name: '14:00 Ana Exemplo' })).getByRole('button', { name: 'Aprovar' })).toBeInTheDocument()
    await userEvent.click(within(list).getByRole('button', { name: 'Recusar' }))
    await userEvent.type(within(list).getByLabelText(/Mensagem para a paciente/), 'Nesse dia não posso.')
    await userEvent.click(within(list).getByRole('button', { name: 'Recusar o pedido' }))
    expect(repo.decide).toHaveBeenCalledWith('r1', 'declined', 'Nesse dia não posso.')
    expect(await screen.findByRole('status')).toHaveTextContent('Pedido recusado. A paciente é avisada na app e por email.')
    expect(screen.queryByRole('region', { name: 'Pedidos por aprovar' })).not.toBeInTheDocument()
  })
})

describe('approving a request (INU-96)', () => {
  it('approves from the agenda card, without a message', async () => {
    const data = sample()
    const request: Appointment = {
      id: 'r2', patient_id: 'p1', consult_type_id: 't2', location_id: 'l1',
      starts_at: '2026-12-14T15:00:00.000Z', ends_at: '2026-12-14T15:30:00.000Z', price_eur: 40, status: 'requested',
    }
    data.appointments.push(request)
    data.requests = [request]
    const repo = fakeRepository(data)
    render(<AgendaPage repository={repo} today={TODAY} />)
    const card = await screen.findByRole('listitem', { name: '15:00 Ana Exemplo' })
    expect(within(card).getByText('Pedido')).toBeInTheDocument()
    await userEvent.click(within(card).getByRole('button', { name: 'Aprovar' }))
    expect(repo.decide).toHaveBeenCalledWith('r2', 'confirmed', null)
    expect(await screen.findByRole('status')).toHaveTextContent('Consulta confirmada. A paciente é avisada na app e por email.')
    expect(within(screen.getByRole('listitem', { name: '15:00 Ana Exemplo' })).queryByText('Pedido')).not.toBeInTheDocument()
  })
})

describe('AgendaSettings', () => {
  it('creates a consult type and archives it', async () => {
    const repo = fakeRepository()
    render(<AgendaSettings repository={repo} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Novo tipo' }))
    const form = screen.getByRole('form', { name: 'Novo tipo de consulta' })
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar o tipo' }))
    expect(within(form).getByText('Escreva o nome do tipo de consulta.')).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Nome'), 'Consulta de grupo')
    await userEvent.type(within(form).getByLabelText('Preço (€, opcional)'), '25,5')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar o tipo' }))
    expect(repo.saveType).toHaveBeenCalledWith({ name: 'Consulta de grupo', duration_minutes: 60, price_eur: 25.5 }, undefined)
    const item = await screen.findByRole('listitem', { name: 'Consulta de grupo' })
    await userEvent.click(within(item).getByRole('button', { name: 'Arquivar' }))
    expect(repo.setTypeActive).toHaveBeenCalledWith('t10', false)
    expect(await within(screen.getByRole('listitem', { name: 'Consulta de grupo' })).findByText('Arquivado')).toBeInTheDocument()
  })

  it('creates an online location with the pasted link', async () => {
    const repo = fakeRepository()
    render(<AgendaSettings repository={repo} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Novo local' }))
    const form = screen.getByRole('form', { name: 'Novo local' })
    await userEvent.click(within(form).getByLabelText('Online'))
    await userEvent.type(within(form).getByLabelText('Nome'), 'Sala online')
    await userEvent.type(within(form).getByLabelText('Link da sala de videochamada'), 'http://video.example')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar o local' }))
    expect(within(form).getByText(/a começar por https:\/\//)).toBeInTheDocument()
    await userEvent.clear(within(form).getByLabelText('Link da sala de videochamada'))
    await userEvent.type(within(form).getByLabelText('Link da sala de videochamada'), 'https://video.example/outra')
    await userEvent.click(within(form).getByRole('button', { name: 'Guardar o local' }))
    expect(repo.saveLocation).toHaveBeenCalledWith(
      { kind: 'online', name: 'Sala online', address: null, meeting_url: 'https://video.example/outra' },
      undefined,
    )
  })
})

describe('readSection', () => {
  it('opens the agenda at home and keeps patients in the menu', () => {
    expect(readSection('', false)).toBe('agenda')
    expect(readSection('#/', false)).toBe('agenda')
    expect(readSection('#/agenda/definicoes', false)).toBe('agenda')
    expect(readSection('#/agenda/horarios', false)).toBe('agenda')
    expect(readSection('#/agenda/lista-de-espera', false)).toBe('agenda')
    expect(readSection('#/pacientes', false)).toBe('pacientes')
    expect(readSection('#/pacientes/p1/plano', true)).toBe('pacientes')
    expect(readSection('#/reports', false)).toBe('reports')
    expect(readSection('#/perfil', false)).toBe('perfil')
  })
})

describe('requests from the public page (INU-98)', () => {
  const publicRequest: Appointment = {
    id: 'r9', patient_id: null, consult_type_id: 't1', location_id: 'l2',
    starts_at: '2026-12-15T10:00:00.000Z', ends_at: '2026-12-15T11:00:00.000Z', price_eur: 60, status: 'requested',
    request: { name: 'Marta Inventada', email: 'marta@exemplo.pt', phone: '910000000', note: 'De manhã, se der.' },
  }
  function withRequest() {
    const data = sample()
    data.requests = [publicRequest]
    return data
  }

  it('shows the contacts and approves by creating a new record', async () => {
    const repo = fakeRepository(withRequest())
    render(<AgendaPage repository={repo} today="2026-12-14" />)
    const list = await screen.findByRole('region', { name: 'Pedidos por aprovar' })
    expect(within(list).getByText('Marta Inventada')).toBeInTheDocument()
    expect(within(list).getByText(/910000000/)).toHaveTextContent('De manhã, se der.')
    await userEvent.click(within(list).getByRole('button', { name: 'Aprovar' }))
    expect(repo.decide).not.toHaveBeenCalled()
    await userEvent.click(within(list).getByRole('button', { name: 'Aprovar e criar a ficha' }))
    expect(repo.decide).toHaveBeenCalledWith('r9', 'confirmed', null, 'new')
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Consulta confirmada. A resposta seguiu por email. A ficha foi criada: confirme nela o grupo (com ou sem GLP-1). Envie-lhe o link da videochamada.',
    )
  })

  it('suggests the patient with the same email', async () => {
    const data = withRequest()
    data.patients = [...data.patients, { id: 'p3', name: 'Marta I.', status: 'no_app', email: 'Marta@exemplo.pt' }]
    const repo = fakeRepository(data)
    render(<AgendaPage repository={repo} today="2026-12-14" />)
    const list = await screen.findByRole('region', { name: 'Pedidos por aprovar' })
    await userEvent.click(within(list).getByRole('button', { name: 'Aprovar' }))
    expect(within(list).getByLabelText('Ficha da paciente')).toHaveValue('p3')
    await userEvent.click(within(list).getByRole('button', { name: 'Aprovar e associar' }))
    expect(repo.decide).toHaveBeenCalledWith('r9', 'confirmed', null, 'p3')
  })

  it('declines without a message, since there is no app to show it', async () => {
    const repo = fakeRepository(withRequest())
    render(<AgendaPage repository={repo} today="2026-12-14" />)
    const list = await screen.findByRole('region', { name: 'Pedidos por aprovar' })
    await userEvent.click(within(list).getByRole('button', { name: 'Recusar' }))
    expect(within(list).queryByRole('textbox')).not.toBeInTheDocument()
    await userEvent.click(within(list).getByRole('button', { name: 'Recusar o pedido' }))
    expect(repo.decide).toHaveBeenCalledWith('r9', 'declined', null)
    expect(await screen.findByRole('status')).toHaveTextContent('Pedido recusado. A resposta seguiu por email.')
  })
})
