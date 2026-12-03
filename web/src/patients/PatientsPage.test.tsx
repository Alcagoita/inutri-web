import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PatientsPage } from './PatientsPage'
import { PatientsError, type PatientsData, type PatientsRepository } from './repository'
import { reactivatedStatus, type Patient } from './model'

// Made-up patients only.
const TODAY = '2026-12-02'

function fakeRepository(start: Partial<PatientsData> = {}) {
  const data: PatientsData = {
    patients: [
      {
        id: 'p1',
        name: 'Ana Martins',
        email: 'ana.m@exemplo.pt',
        on_glp1: true,
        status: 'active',
        invited_at: '2026-10-01T10:00:00Z',
        activated_at: '2026-10-02T10:00:00Z',
        next_consult_date: '2026-12-07',
      },
      {
        id: 'p2',
        name: 'Eva Lopes',
        email: 'eva.l@exemplo.pt',
        on_glp1: false,
        status: 'invited',
        invited_at: '2026-11-30T10:00:00Z',
        activated_at: null,
        next_consult_date: null,
      },
    ],
    plans: [{ patient_id: 'p1', start_date: '2026-09-01', end_date: '2026-12-05' }],
    weights: [
      { patient_id: 'p1', measured_on: '2026-09-01', value: 86.5 },
      { patient_id: 'p1', measured_on: '2026-11-01', value: 80.2 },
    ],
    feedback: [{ patient_id: 'p1', submitted_at: '2026-12-01T10:00:00Z', read_at: null }],
    ...start,
  }
  const invites: string[] = []
  let failInvite = false
  const repo: PatientsRepository = {
    async load() {
      return structuredClone(data)
    },
    async create(draft) {
      if (data.patients.some((p) => p.email === draft.email)) throw new PatientsError('Já existe uma paciente com este email.')
      const id = `p${data.patients.length + 1}`
      data.patients.push({ id, ...draft, status: 'invited', invited_at: null, activated_at: null })
      return id
    },
    async update(id, draft) {
      Object.assign(data.patients.find((p) => p.id === id)!, draft)
    },
    async invite(id) {
      if (failInvite) throw new PatientsError('O email do convite não seguiu. Tente outra vez daqui a pouco.')
      invites.push(id)
    },
    async setAccess(patient, active) {
      const p = data.patients.find((x) => x.id === patient.id)! as Patient
      p.status = active ? reactivatedStatus(p) : 'deactivated'
    },
  }
  return { repo, data, invites, failInvite: () => (failInvite = true) }
}

const table = () => screen.findByRole('table')
const rowOf = async (name: string) => (await screen.findByRole('link', { name })).closest('tr')!

describe('patients list', () => {
  it('shows name, group, plan, next consult, weight trend, last feedback and app status', async () => {
    render(<PatientsPage repository={fakeRepository().repo} today={TODAY} />)
    const ana = within(await rowOf('Ana Martins'))
    expect(ana.getByText('Com GLP-1')).toBeInTheDocument()
    expect(ana.getByText(/1 set – 5 dez 2026/)).toBeInTheDocument()
    expect(ana.getByText('Acaba em 3 dias · marque também a próxima consulta')).toBeInTheDocument()
    expect(ana.getByText('7 dez')).toBeInTheDocument()
    expect(ana.getByText('−6,3 kg')).toBeInTheDocument()
    expect(ana.getByText('Por ler · ontem')).toBeInTheDocument()
    expect(ana.getByText('Ativa')).toBeInTheDocument()
    const eva = within(await rowOf('Eva Lopes'))
    expect(eva.getByText('Ainda sem plano')).toBeInTheDocument()
    expect(eva.getByText('Por marcar')).toBeInTheDocument()
    expect(eva.getByText('Convite enviado')).toBeInTheDocument()
  })

  it('searches and filters', async () => {
    render(<PatientsPage repository={fakeRepository().repo} today={TODAY} />)
    await table()
    await userEvent.type(screen.getByLabelText('Procurar paciente'), 'eva')
    expect(screen.queryByRole('link', { name: 'Ana Martins' })).not.toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText('Procurar paciente'))
    await userEvent.click(screen.getByRole('button', { name: /^Plano a terminar/ }))
    expect(screen.getByRole('link', { name: 'Ana Martins' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Eva Lopes' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Sem GLP-1/ }))
    expect(screen.getByRole('link', { name: 'Eva Lopes' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Todos (2)' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('opens her page from her name, and shows a patient without the app', async () => {
    const noApp: Patient = {
      id: 'p3',
      name: 'Gil Matos',
      email: null,
      on_glp1: false,
      status: 'no_app',
      invited_at: null,
      activated_at: null,
      next_consult_date: null,
    }
    const { repo, data } = fakeRepository()
    data.patients.push(noApp)
    render(<PatientsPage repository={repo} today={TODAY} />)
    expect(await screen.findByRole('link', { name: 'Ana Martins' })).toHaveAttribute('href', '#/pacientes/p1')
    expect(within(await rowOf('Gil Matos')).getByText('Sem app')).toBeInTheDocument()
  })

  it('says when there are no patients yet', async () => {
    render(<PatientsPage repository={fakeRepository({ patients: [] }).repo} today={TODAY} />)
    expect(await screen.findByText('Ainda não há pacientes. Crie a primeira.')).toBeInTheDocument()
  })
})

describe('create a patient', () => {
  async function fillNew(name: string, email: string) {
    await userEvent.click(await screen.findByRole('button', { name: '+ Criar paciente' }))
    await userEvent.type(screen.getByLabelText('Nome'), name)
    await userEvent.type(screen.getByLabelText('Email'), email)
    await userEvent.click(screen.getByLabelText('Sem GLP-1'))
    await userEvent.click(screen.getByRole('button', { name: 'Criar e enviar convite' }))
  }

  it('creates her and sends the invite with a 6-digit code', async () => {
    const { repo, data, invites } = fakeRepository()
    render(<PatientsPage repository={repo} today={TODAY} />)
    await fillNew('Filipa Rocha', 'Filipa.R@Exemplo.pt')
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Filipa Rocha foi criada. O convite seguiu para filipa.r@exemplo.pt, com um código de 6 dígitos',
    )
    expect(data.patients.at(-1)).toMatchObject({ name: 'Filipa Rocha', email: 'filipa.r@exemplo.pt', on_glp1: false })
    expect(invites).toEqual(['p3'])
    expect(within(await rowOf('Filipa Rocha')).getByText('Convite enviado')).toBeInTheDocument()
  })

  it('checks the form before saving', async () => {
    const { repo, data } = fakeRepository()
    render(<PatientsPage repository={repo} today={TODAY} />)
    await userEvent.click(await screen.findByRole('button', { name: '+ Criar paciente' }))
    await userEvent.click(screen.getByRole('button', { name: 'Criar e enviar convite' }))
    expect(screen.getByText('Escreva o nome.')).toBeInTheDocument()
    expect(screen.getByText('Escolha o grupo.')).toBeInTheDocument()
    expect(data.patients).toHaveLength(2)
  })

  it('refuses an email already in use', async () => {
    render(<PatientsPage repository={fakeRepository().repo} today={TODAY} />)
    await fillNew('Outra Ana', 'ana.m@exemplo.pt')
    expect(await screen.findByRole('alert')).toHaveTextContent('Já existe uma paciente com este email.')
  })

  it('keeps the patient when the invite fails, and says to send it again', async () => {
    const { repo, data, failInvite } = fakeRepository()
    failInvite()
    render(<PatientsPage repository={repo} today={TODAY} />)
    await fillNew('Filipa Rocha', 'filipa.r@exemplo.pt')
    expect(await screen.findByRole('alert')).toHaveTextContent('Filipa Rocha foi criada, mas o convite não seguiu')
    expect(data.patients).toHaveLength(3)
    expect(screen.getByRole('button', { name: 'Reenviar convite' })).toBeInTheDocument()
  })
})

describe('edit and access', () => {
  it('saves the next consult, shown in the list', async () => {
    render(<PatientsPage repository={fakeRepository().repo} today={TODAY} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Eva Lopes' }))
    await userEvent.type(screen.getByLabelText('Próxima consulta'), '2026-12-20')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(within(await rowOf('Eva Lopes')).getByText('20 dez')).toBeInTheDocument()
  })

  it('sends the invite again to an invited patient', async () => {
    const { repo, invites } = fakeRepository()
    render(<PatientsPage repository={repo} today={TODAY} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Eva Lopes' }))
    await userEvent.click(screen.getByRole('button', { name: 'Reenviar convite' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Convite reenviado para eva.l@exemplo.pt, com um código novo.')
    expect(invites).toEqual(['p2'])
  })

  it('an active patient has no invite to send, and her email stays fixed', async () => {
    render(<PatientsPage repository={fakeRepository().repo} today={TODAY} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Ana Martins' }))
    expect(screen.queryByRole('button', { name: 'Reenviar convite' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toBeDisabled()
  })

  it('deactivates and reactivates the access, keeping the data', async () => {
    const { repo, data } = fakeRepository()
    render(<PatientsPage repository={repo} today={TODAY} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Ana Martins' }))
    await userEvent.click(screen.getByRole('button', { name: 'Desativar acesso' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Ana Martins deixa de entrar na app. Os dados ficam todos guardados.')
    expect(within(await rowOf('Ana Martins')).getByText('Desativada')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Reativar acesso' }))
    expect(await within(await rowOf('Ana Martins')).findByText('Ativa')).toBeInTheDocument()
    expect(data.patients[0].status).toBe('active')
  })
})

it('says the server is not set up', () => {
  render(<PatientsPage repository={null} today={TODAY} />)
  expect(screen.getByText('O servidor ainda não está configurado neste website.')).toBeInTheDocument()
})
