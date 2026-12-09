// The professional's profile (INU-82): her licence number (cédula profissional) and phone, for the plan PDF.
// Pure rules, so they can be tested without a server. Made-up data only in tests.

export interface Profile {
  name: string
  email: string
  license_number: string | null
  phone: string | null
}

/** The two fields she edits, as typed. */
export interface ContactsForm {
  license_number: string
  phone: string
}

export type ContactsErrors = Partial<Record<keyof ContactsForm, string>>

/** Both are optional; the PDF leaves out the ones that are empty. */
export function validateContacts(form: ContactsForm): ContactsErrors {
  const errors: ContactsErrors = {}
  const license = form.license_number.trim()
  if (license && !/^[\p{L}\d][\p{L}\d ./-]{0,29}$/u.test(license))
    errors.license_number = 'Use só letras, números, espaços, pontos, barras ou hífens (até 30).'
  const phone = form.phone.trim()
  if (phone) {
    const digits = phone.replace(/\D/g, '').length
    if (!/^\+?[\d ()-]+$/.test(phone) || digits < 9 || digits > 15)
      errors.phone = 'Escreva um telefone com 9 a 15 algarismos, por exemplo 912 345 678 ou +351 912 345 678.'
  }
  return errors
}

/** What goes to the database: trimmed text, or null when empty. */
export function contactsToSave(form: ContactsForm): { license_number: string | null; phone: string | null } {
  return { license_number: form.license_number.trim() || null, phone: form.phone.trim() || null }
}

export function contactsForm(profile: Profile): ContactsForm {
  return { license_number: profile.license_number ?? '', phone: profile.phone ?? '' }
}
