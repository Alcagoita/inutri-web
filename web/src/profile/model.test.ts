import { contactsForm, contactsToSave, validateContacts } from './model'

// Made-up licence numbers and phones only.
describe('profile contacts (INU-82)', () => {
  it('accepts both empty: the PDF leaves them out', () => {
    expect(validateContacts({ license_number: '', phone: '  ' })).toEqual({})
    expect(contactsToSave({ license_number: '  ', phone: '' })).toEqual({ license_number: null, phone: null })
  })

  it('accepts a licence number and a Portuguese or international phone, trimmed', () => {
    expect(validateContacts({ license_number: '0000N', phone: '912 345 678' })).toEqual({})
    expect(validateContacts({ license_number: 'CP 12/34-5', phone: '+351 912 345 678' })).toEqual({})
    expect(contactsToSave({ license_number: ' 0000N ', phone: ' +351 912 345 678 ' })).toEqual({
      license_number: '0000N',
      phone: '+351 912 345 678',
    })
  })

  it('refuses odd characters, a long licence number and phones too short or with letters', () => {
    expect(validateContacts({ license_number: '12#4', phone: '' }).license_number).toBeDefined()
    expect(validateContacts({ license_number: 'N'.repeat(31), phone: '' }).license_number).toBeDefined()
    expect(validateContacts({ license_number: '', phone: '12345' }).phone).toBeDefined()
    expect(validateContacts({ license_number: '', phone: '91234567a' }).phone).toBeDefined()
    expect(validateContacts({ license_number: '', phone: '1234567890123456' }).phone).toBeDefined()
  })

  it('fills the form from the profile, empty when not set', () => {
    expect(contactsForm({ name: 'Dra. Teste', email: 'teste@example.com', license_number: null, phone: '912 000 000' })).toEqual({
      license_number: '',
      phone: '912 000 000',
    })
  })
})
