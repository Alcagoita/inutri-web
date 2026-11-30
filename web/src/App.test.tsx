import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from './App'

describe('entry screen', () => {
  it('shows the app name, the login form and the server status', async () => {
    render(<App check={() => Promise.resolve('connected')} />)
    expect(screen.getByText(__APP_NAME__)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Entrar' })).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toBeInTheDocument()
    expect(screen.getByLabelText('Palavra-passe')).toBeInTheDocument()
    expect(await screen.findByText('Ligado ao servidor')).toBeInTheDocument()
  })

  it('says login is not active yet instead of sending anything', async () => {
    render(<App check={() => Promise.resolve('not-configured')} />)
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(screen.getByRole('status')).toHaveTextContent('O login ainda não está ativo')
    expect(await screen.findByText('Servidor por configurar')).toBeInTheDocument()
  })
})
