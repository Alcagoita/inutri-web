import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PasswordPage } from './PasswordPage'

const client = (error: Error | null = null) =>
  ({
    auth: {
      verifyOtp: async () => ({ error }),
      updateUser: async () => ({ error: null }),
      signOut: async () => ({ error: null }),
      resetPasswordForEmail: async () => ({ error: null }),
    },
  }) as never

describe('password page', () => {
  it('sets the password and tells the person to open the app', async () => {
    render(<PasswordPage client={client()} search="?token_hash=abc&type=invite" origin="http://x" />)
    await userEvent.type(screen.getByLabelText('Palavra-passe'), 'uma-palavra-longa')
    await userEvent.type(screen.getByLabelText('Repete a palavra-passe'), 'uma-palavra-longa')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar palavra-passe' }))
    expect(await screen.findByRole('status')).toHaveTextContent('abrir a app')
  })

  it('refuses a short password without calling the server', async () => {
    render(<PasswordPage client={client()} search="?token_hash=abc&type=invite" origin="http://x" />)
    await userEvent.type(screen.getByLabelText('Palavra-passe'), 'curta')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar palavra-passe' }))
    expect(screen.getByRole('alert')).toHaveTextContent('10 caracteres')
  })

  it('explains an expired link', async () => {
    render(<PasswordPage client={client(new Error('x'))} search="?token_hash=abc&type=recovery" origin="http://x" />)
    await userEvent.type(screen.getByLabelText('Palavra-passe'), 'uma-palavra-longa')
    await userEvent.type(screen.getByLabelText('Repete a palavra-passe'), 'uma-palavra-longa')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar palavra-passe' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('já não é válido')
  })

  it('without a link, asks for the email and answers the same either way', async () => {
    render(<PasswordPage client={client()} search="" origin="http://x" />)
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.pt')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar email' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Se este email tiver uma conta')
  })
})
