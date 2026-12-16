import {
  answerLines,
  checkReply,
  filterItems,
  lastRecord,
  lastRecordLabel,
  measurementGroups,
  newCount,
  openQuestion,
  readCorrection,
  reportItems,
  stateQuestions,
  stateSummary,
  weekRange,
  whenLabel,
} from './model'
import { ana, feedbackAna, measure, sample, states } from './fixtures'

describe('feedback answers', () => {
  it('asks the database for the state of day and option answers only', () => {
    expect(stateQuestions(feedbackAna.answers)).toEqual([
      { question: 'adesao_dias', value: '5' },
      { question: 'agua_dias', value: '3' },
      { question: 'energia', value: 'baixa' },
    ])
  })

  it('lists behaviours first and weight last, with the three states and readable values', () => {
    const lines = answerLines(feedbackAna.answers, states)
    expect(lines.map((l) => l.key)).toEqual(['adesao_dias', 'agua_dias', 'energia', 'sintomas', 'dificuldade', 'peso'])
    expect(lines[0]).toEqual({ key: 'adesao_dias', label: 'Seguir o plano', value: '5 dias', state: 'correu_bem' })
    expect(lines[2]).toMatchObject({ value: 'Baixa', state: 'ficou_para_a_proxima' })
    expect(lines[3]).toMatchObject({ value: 'Náuseas', state: null })
    expect(lines[5]).toMatchObject({ value: '84,2 kg', state: null })
  })

  it('keeps the open question apart from the answers', () => {
    expect(openQuestion(feedbackAna.answers)).toBe('Posso trocar o lanche?')
    expect(openQuestion({ mensagem: '  ' })).toBeNull()
    expect(answerLines(feedbackAna.answers, states).some((l) => l.key === 'mensagem')).toBe(false)
  })

  it('sums up the states as counts, never as a score', () => {
    expect(stateSummary(answerLines(feedbackAna.answers, states))).toBe('1 correu bem, 1 a construir, 1 para a próxima')
    expect(stateSummary([])).toBe('sem respostas com estado')
  })
})

describe('the list', () => {
  const d = sample()
  const items = reportItems(d.patients, d.feedback, d.measurements, d.scans, d.states)

  it('has a feedback, its question, one measurement per patient and day, and the product, newest first', () => {
    expect(items.map((i) => i.key)).toEqual(['f-f1', 'q-f1', 'm-p2|2026-12-03', 'p-s1'])
    expect(items[0].summary).toBe('Semana 12 · 1 correu bem, 1 a construir, 1 para a próxima')
    expect(items[1].summary).toBe('«Posso trocar o lanche?»')
    expect(items[2].summary).toBe('Peso 79,4 kg · perímetro da cintura 91 cm · por confirmar')
  })

  it('counts unread feedback, pending measurements and unknown products as new', () => {
    expect(newCount(items)).toBe(4)
    const read = reportItems(d.patients, [{ ...feedbackAna, read_at: '2026-12-04T10:00:00Z', reply: 'Sim.' }], [], [], d.states)
    expect(newCount(read)).toBe(0)
    expect(read[0].summary).toMatch(/· respondido$/)
  })

  it('filters by type and by patient', () => {
    expect(filterItems(items, 'measurement', '').map((i) => i.type)).toEqual(['measurement'])
    expect(filterItems(items, 'all', ana.id).map((i) => i.key)).toEqual(['f-f1', 'q-f1', 'p-s1'])
    expect(filterItems(items, 'measurement', ana.id)).toEqual([])
  })

  it('groups only the patient’s own entries', () => {
    expect(measurementGroups(d.measurements).map((g) => g.items.map((m) => m.id))).toEqual([['m1', 'm2']])
  })
})

describe('dates', () => {
  const now = new Date('2026-12-04T15:00:00Z')
  it('says today, yesterday, the weekday, or the date', () => {
    expect(whenLabel('2026-12-04T09:12:00Z', now)).toBe('Hoje, 09:12')
    expect(whenLabel('2026-12-03T20:30:00Z', now)).toBe('Ontem, 20:30')
    expect(whenLabel('2026-12-01T10:00:00Z', now)).toBe('Terça-feira')
    expect(whenLabel('2026-11-16T10:00:00Z', now)).toBe('16 nov')
  })
  it('writes the week range', () => {
    expect(weekRange('2026-11-16', '2026-11-22')).toBe('16–22 nov')
    expect(weekRange('2026-11-30', '2026-12-06')).toBe('30 nov – 6 dez')
  })
})

describe('measurements', () => {
  const all = sample().measurements
  it('compares with her own last confirmed record of the same kind', () => {
    expect(lastRecord(all[0], all)?.id).toBe('m0')
    expect(lastRecordLabel(lastRecord(all[0], all))).toBe('80,1 kg · consulta 16 nov')
    expect(lastRecordLabel(lastRecord(all[1], all))).toBe('Primeiro registo')
  })
  it('ignores later records and other patients', () => {
    const later = measure({ id: 'm9', measured_on: '2026-12-10', status: 'confirmed' })
    const other = measure({ id: 'm8', patient_id: 'p1', measured_on: '2026-12-01', status: 'confirmed' })
    expect(lastRecord(all[0], [...all, later, other])?.id).toBe('m0')
  })
  it('reads a corrected value with comma or dot and one decimal', () => {
    expect(readCorrection('79,1', 'kg')).toBe(79.1)
    expect(readCorrection(' 80 ', 'kg')).toBe(80)
    expect(readCorrection('79,15', 'kg')).toBeNull()
    expect(readCorrection('0', 'cm')).toBeNull()
    expect(readCorrection('abc', 'kg')).toBeNull()
    expect(readCorrection('120', 'percent')).toBeNull()
  })
})

describe('the reply', () => {
  it('is required and short', () => {
    expect(checkReply('  ')).toBe('Escreva a resposta.')
    expect(checkReply('a'.repeat(501))).toMatch(/até 500/)
    expect(checkReply('Boa semana!')).toBeNull()
  })
})
