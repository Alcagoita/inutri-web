import {
  age,
  attachmentPath,
  checkFile,
  downloadName,
  nameFromFile,
  noteDefaultDate,
  noteLabel,
  recordToForm,
  sortNotes,
  validateNote,
  validateRecord,
  type ClinicalNote,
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
    })
    expect(f).toMatchObject({ birth_date: '1984-03-12', sex: 'female', height_cm: '166,5', allergies: 'Nenhuma conhecida', phone: '' })
  })

  it('saves trimmed values; empty fields become empty in the database', () => {
    const result = validateRecord(form({ name: ' Ana Martins ', height_cm: '166', phone: '+351 900 000 000', goals: '  Caminhar mais  ' }), TODAY)
    expect(result).toEqual({
      name: 'Ana Martins',
      record: {
        birth_date: null, sex: null, profession: null, phone: '+351 900 000 000', height_cm: 166, doctor: null, history: null,
        usual_medication: null, allergies: null, lab_results: null, habits: null, weight_history: null, goals: 'Caminhar mais',
      },
    })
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

describe('consult notes', () => {
  const note = (id: string, consult_date: string, created_at = '2026-12-01T10:00:00Z'): ClinicalNote => ({ id, consult_date, text: 'x', created_at })

  it('newest first; the same day, the last written first', () => {
    const sorted = sortNotes([note('a', '2026-09-01'), note('b', '2026-11-16'), note('c', '2026-11-16', '2026-12-02T10:00:00Z')])
    expect(sorted.map((n) => n.id)).toEqual(['c', 'b', 'a'])
  })

  it('the first note comes with the first consult date, the next ones with today', () => {
    expect(noteDefaultDate([], '2026-09-01', TODAY)).toBe('2026-09-01')
    expect(noteDefaultDate([note('a', '2026-09-01')], '2026-09-01', TODAY)).toBe(TODAY)
  })

  it('marks the note of the first consult', () => {
    expect(noteLabel({ consult_date: '2026-09-01' }, '2026-09-01')).toBe('1 set 2026 · primeira consulta')
    expect(noteLabel({ consult_date: '2026-11-16' }, '2026-09-01')).toBe('16 nov 2026')
  })

  it('a note needs a date not after today and some text', () => {
    expect(validateNote('2026-12-05', ' ', TODAY)).toEqual({ date: 'A data não pode ser depois de hoje.', text: 'Escreva a nota.' })
    expect(validateNote('2026-12-04', 'Avaliação inicial', TODAY)).toEqual({})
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
