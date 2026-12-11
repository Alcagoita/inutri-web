import {
  age,
  attachmentPath,
  checkFile,
  downloadName,
  nameFromFile,
  readHeight,
  readWeight,
  recordToForm,
  validateRecord,
  type RecordForm,
} from './model'

// Made-up data only.
const TODAY = '2026-12-04'
const form = (over: Partial<RecordForm> = {}): RecordForm => ({ ...recordToForm('Ana Martins', null), ...over })

describe('the record', () => {
  it('a new record has only the name', () => {
    expect(form()).toMatchObject({ name: 'Ana Martins', birth_date: '', height_cm: '', goals: '' })
  })

  it('fills from a saved record, height with a comma', () => {
    const f = recordToForm('Ana Martins', {
      birth_date: '1984-03-12', sex: 'female', profession: 'Professora', phone: null, height_cm: 166.5, doctor: null, history: null,
      usual_medication: null, allergies: 'Nenhuma conhecida', lab_results: null, habits: null, weight_history: null, goals: null,
      initial_weight_kg: 92.4, target_weight_kg: 80,
    })
    expect(f).toMatchObject({ birth_date: '1984-03-12', sex: 'female', height_cm: '166,5', allergies: 'Nenhuma conhecida', phone: '', initial_weight_kg: '92,4', target_weight_kg: '80' })
  })

  it('saves trimmed values; empty fields become empty in the database', () => {
    const result = validateRecord(form({ name: ' Ana Martins ', height_cm: '166', phone: '+351 900 000 000', goals: '  Caminhar mais  ' }), TODAY)
    expect(result).toEqual({
      name: 'Ana Martins',
      record: {
        birth_date: null, sex: null, profession: null, phone: '+351 900 000 000', height_cm: 166, doctor: null, history: null,
        usual_medication: null, allergies: null, lab_results: null, habits: null, weight_history: null, goals: 'Caminhar mais',
        initial_weight_kg: null, target_weight_kg: null,
      },
    })
  })

  it('saves the initial and target weight in kg, with a comma or a point (INU-88)', () => {
    const result = validateRecord(form({ initial_weight_kg: '92,4', target_weight_kg: ' 80.0 ' }), TODAY)
    expect('record' in result && result.record).toMatchObject({ initial_weight_kg: 92.4, target_weight_kg: 80 })
  })

  it('refuses a weight outside 20 to 400 kg, in grams or with two decimals (INU-88)', () => {
    for (const typed of ['15', '401', '72500', '72,55', 'setenta']) {
      const result = validateRecord(form({ initial_weight_kg: typed, target_weight_kg: typed }), TODAY)
      expect('errors' in result && result.errors).toEqual({
        initial_weight_kg: 'Peso em kg, entre 20 e 400 (por exemplo 72,5).',
        target_weight_kg: 'Peso em kg, entre 20 e 400 (por exemplo 72,5).',
      })
    }
  })

  it('reads a height and a weight as typed, or nothing when blank or not valid', () => {
    expect(readHeight('166,5')).toBe(166.5)
    expect(readHeight('1,66')).toBeNull()
    expect(readHeight('')).toBeNull()
    expect(readWeight('20')).toBe(20)
    expect(readWeight('400')).toBe(400)
    expect(readWeight('19,9')).toBeNull()
    expect(readWeight(' ')).toBeNull()
  })

  it('keeps the sex chosen (INU-77)', () => {
    const result = validateRecord(form({ sex: 'male' }), TODAY)
    expect('record' in result && result.record.sex).toBe('male')
  })

  it('refuses no name, a future birth date, a height in metres and letters in the phone', () => {
    const result = validateRecord(form({ name: ' ', birth_date: '2027-01-01', height_cm: '1,66', phone: 'ligar à tarde' }), TODAY)
    expect('errors' in result && Object.keys(result.errors).sort()).toEqual(['birth_date', 'height_cm', 'name', 'phone'])
  })

  it('counts whole years', () => {
    expect(age('1984-03-12', TODAY)).toBe(42)
    expect(age('1984-12-05', TODAY)).toBe(41)
    expect(age('1984-12-04', TODAY)).toBe(42)
    expect(age(null, TODAY)).toBeNull()
  })
})

describe('attachments', () => {
  it('accepts PDF and images up to 10 MB', () => {
    expect(checkFile({ name: 'analises.pdf', type: 'application/pdf', size: 1000 })).toBeNull()
    expect(checkFile({ name: 'analises.docx', type: '', size: 1000 })).toBe('Só PDF ou imagens (PNG, JPG).')
    expect(checkFile({ name: 'a.pdf', type: 'application/pdf', size: 11 * 1024 * 1024 })).toBe('O ficheiro tem mais de 10 MB.')
  })

  it('stores the file in the patient’s folder, named only by its id', () => {
    expect(attachmentPath('pat-1', 'att-1', 'Análises de glicemia agosto.PDF')).toBe('pat-1/att-1.pdf')
  })

  it('names the file from its name and back', () => {
    expect(nameFromFile('analises_agosto-2026.pdf')).toBe('analises agosto 2026')
    expect(downloadName({ name: 'Análises: agosto', storage_path: 'pat-1/att-1.pdf' })).toBe('Análises  agosto.pdf')
  })
})
