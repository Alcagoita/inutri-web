import { useEffect, useState } from 'react'
import { PatientsError } from '../patients/repository'
import { contactsForm, contactsToSave, validateContacts, type ContactsErrors, type ContactsForm, type Profile } from './model'
import type { ProfileRepository } from './repository'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

/** Her profile (INU-82): name and email as the account has them, and the licence number and phone for the plan PDF. */
export function ProfilePage({ repository }: { repository: ProfileRepository | null }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [form, setForm] = useState<ContactsForm>({ license_number: '', phone: '' })
  const [errors, setErrors] = useState<ContactsErrors>({})
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!repository) return
    repository
      .load()
      .then((p) => {
        setProfile(p)
        setForm(contactsForm(p))
      })
      .catch((e) => setNotice({ text: message(e), error: true }))
  }, [repository])

  async function save() {
    if (!repository) return
    const found = validateContacts(form)
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true)
    setNotice(null)
    try {
      await repository.save(contactsToSave(form))
      setNotice({ text: 'Perfil guardado.' })
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="foods">
      <div className="foods-head">
        <div>
          <h1>Perfil</h1>
          <p className="muted">Os seus contactos profissionais, para o PDF do plano.</p>
        </div>
      </div>
      {notice && (
        <p className={`foods-notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}
      {!repository ? (
        <p className="muted">Sem ligação ao servidor.</p>
      ) : !profile ? (
        !notice && <p className="muted">A carregar…</p>
      ) : (
        <form
          className="card profile-form"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <p>
            {profile.name} · {profile.email}
          </p>
          <div className="field">
            <label htmlFor="profile-license">Cédula profissional</label>
            <input
              id="profile-license"
              value={form.license_number}
              aria-invalid={errors.license_number ? true : undefined}
              onChange={(e) => setForm({ ...form, license_number: e.target.value })}
            />
            {errors.license_number && <span className="field-error">{errors.license_number}</span>}
          </div>
          <div className="field">
            <label htmlFor="profile-phone">Telefone</label>
            <input
              id="profile-phone"
              type="tel"
              value={form.phone}
              aria-invalid={errors.phone ? true : undefined}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
            {errors.phone && <span className="field-error">{errors.phone}</span>}
          </div>
          <p className="muted small">Aparecem no rodapé do PDF do plano, com o seu email. Os que ficarem vazios não aparecem.</p>
          <div className="form-actions">
            <button type="submit" className="button" disabled={busy}>
              Guardar
            </button>
          </div>
        </form>
      )}
    </main>
  )
}
