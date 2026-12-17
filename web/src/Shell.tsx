import type { ReactNode } from 'react'

export type Section = 'agenda' | 'pacientes' | 'alimentos' | 'documentos' | 'reports' | 'perfil'

const SECTIONS: { id: Section; label: string; href: string }[] = [
  // The agenda is the home page (INU-93); the patient list stays in the menu.
  { id: 'agenda', label: 'Agenda', href: '#/' },
  { id: 'pacientes', label: 'Pacientes', href: '#/pacientes' },
  { id: 'alimentos', label: 'Alimentos', href: '#/alimentos' },
  { id: 'documentos', label: 'Documentos', href: '#/documentos' },
  { id: 'reports', label: 'Relatórios', href: '#/reports' },
]

/** The website's frame after login: top bar with the sections, her name and "Sair". */
export function Shell({
  current,
  name,
  signOut,
  badges = {},
  children,
}: {
  current: Section
  name: string | null
  signOut: () => void
  /** A count next to a section, such as new reports. */
  badges?: Partial<Record<Section, number>>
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
                {!!badges[s.id] && (
                  <span className="badge">
                    {badges[s.id]}
                    <span className="visually-hidden"> novos</span>
                  </span>
                )}
              </a>
            ))}
          </nav>
          <div className="topbar-user">
            {name && (
              <a href="#/perfil" aria-current={current === 'perfil' ? 'page' : undefined} title="Perfil">
                {name}
              </a>
            )}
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
