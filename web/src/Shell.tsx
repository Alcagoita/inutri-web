import type { ReactNode } from 'react'

export type Section = 'pacientes' | 'alimentos' | 'documentos'

const SECTIONS: { id: Section; label: string; href: string }[] = [
  { id: 'pacientes', label: 'Pacientes', href: '#/' },
  { id: 'alimentos', label: 'Alimentos', href: '#/alimentos' },
  { id: 'documentos', label: 'Documentos', href: '#/documentos' },
]

/** The website's frame after login: top bar with the sections, her name and "Sair". */
export function Shell({
  current,
  name,
  signOut,
  children,
}: {
  current: Section
  name: string | null
  signOut: () => void
  children: ReactNode
}) {
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <span className="topbar-name">{__APP_NAME__}</span>
          <nav aria-label="Secções do website">
            {SECTIONS.map((s) => (
              <a key={s.id} href={s.href} aria-current={s.id === current ? 'page' : undefined}>
                {s.label}
              </a>
            ))}
          </nav>
          <div className="topbar-user">
            {name && <span>{name}</span>}
            <button type="button" className="button-secondary" onClick={signOut}>
              Sair
            </button>
          </div>
        </div>
      </header>
      {children}
    </div>
  )
}
