import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ProfilePage } from './ProfilePage'
import type { ProfileRepository } from './repository'

// Made-up professional only.
function fakeRepository() {
  const saved: Parameters<ProfileRepository['save']>[0][] = []
  const repository: ProfileRepository = {
    load: async () => ({ name: 'Dra. Teste Exemplo', email: 'teste@example.com', license_number: null, phone: null }),
    save: async (c) => {
      saved.push(c)
    },
  }
  return { repository, saved }
}

describe('ProfilePage', () => {
  it('saves the licence number and phone for the plan PDF', async () => {
    const user = userEvent.setup()
    const { repository, saved } = fakeRepository()
    render(<ProfilePage repository={repository} />)
    expect(await screen.findByText('Dra. Teste Exemplo · teste@example.com')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Cédula profissional'), '0000N')
    await user.type(screen.getByLabelText('Telefone'), '912 345 678')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(saved).toEqual([{ license_number: '0000N', phone: '912 345 678' }])
    expect(await screen.findByText('Perfil guardado.')).toBeInTheDocument()
  })

  it('does not save a phone that is not a phone', async () => {
    const user = userEvent.setup()
    const { repository, saved } = fakeRepository()
    render(<ProfilePage repository={repository} />)
    await user.type(await screen.findByLabelText('Telefone'), '123')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(saved).toEqual([])
    expect(screen.getByText(/Escreva um telefone com 9 a 15 algarismos/)).toBeInTheDocument()
  })
})
