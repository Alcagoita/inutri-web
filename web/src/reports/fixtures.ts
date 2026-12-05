// Made-up data only (CLAUDE.md rule 10).
import type { ReportsData } from './repository'
import type { FeedbackRow, PatientMeasurement, ReportPatient, StateMap } from './model'
import { stateKey } from './model'

export const ana: ReportPatient = { id: 'p1', name: 'Ana Exemplo', first_consult_date: '2026-09-01' }
export const rita: ReportPatient = { id: 'p2', name: 'Rita Teste', first_consult_date: '2026-11-02' }

export const feedbackAna: FeedbackRow = {
  id: 'f1',
  patient_id: 'p1',
  week_start: '2026-11-23',
  week_end: '2026-11-29',
  on_glp1: true,
  answers: { adesao_dias: 5, agua_dias: 3, energia: 'baixa', sintomas: ['nauseas'], dificuldade: 'Jantares fora', peso: 84.2, mensagem: 'Posso trocar o lanche?' },
  submitted_at: '2026-12-04T09:12:00Z',
  read_at: null,
  reply: null,
  replied_at: null,
}

export const measure = (over: Partial<PatientMeasurement>): PatientMeasurement => ({
  id: 'm1',
  patient_id: 'p2',
  measured_on: '2026-12-03',
  kind: 'weight',
  value: 79.4,
  unit: 'kg',
  recorded_by: 'patient',
  status: 'pending',
  created_at: '2026-12-03T20:30:00Z',
  ...over,
})

export const states: StateMap = new Map([
  [stateKey('adesao_dias', '5'), 'correu_bem'],
  [stateKey('agua_dias', '3'), 'a_construir'],
  [stateKey('energia', 'baixa'), 'ficou_para_a_proxima'],
])

export const sample = (): ReportsData => ({
  patients: [ana, rita],
  feedback: [{ ...feedbackAna }],
  measurements: [
    measure({}),
    measure({ id: 'm2', kind: 'waist', value: 91, unit: 'cm' }),
    measure({ id: 'm0', measured_on: '2026-11-16', value: 80.1, recorded_by: 'professional', status: 'confirmed', created_at: '2026-11-16T10:00:00Z' }),
  ],
  scans: [{ id: 's1', patient_id: 'p1', barcode: '5601234567890', scanned_at: '2026-12-02T18:00:00Z' }],
  states: new Map(states),
  requests: [],
})
