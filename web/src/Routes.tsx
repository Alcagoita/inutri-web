import { useCallback, useEffect, useMemo, useState } from 'react'
import { App } from './App'
import { supabaseAuth } from './auth/supabaseAuth'
import { FoodsPage } from './foods/FoodsPage'
import { PatientPage } from './patients/PatientPage'
import { PatientsPage } from './patients/PatientsPage'
import { supabasePatientRepository } from './patients/patientRepository'
import { supabasePatientsRepository } from './patients/repository'
import { Shell } from './Shell'
import { supabaseFoodsRepository } from './foods/repository'
import { readServerConfig, supabase } from './server'
import { readPatientRoute } from './patients/summary'
import { NewReportsCounter, ReportsPage } from './reports/ReportsPage'
import { supabaseReportsRepository } from './reports/repository'
import { supabaseClinicalRepository } from './clinical/repository'
import { supabaseMeasureRepository } from './measures/repository'
import { supabasePlanRepository } from './plans/repository'
import { LibraryPage } from './documents/LibraryPage'
import { supabaseDocumentRepository } from './documents/repository'
import { ConsentPage } from './consent/ConsentPage'
import { readConsentRoute } from './consent/model'
import { supabaseConsentLinkRepository, supabaseConsentRepository } from './consent/repository'

/** The website's pages, by address hash. Every page sits behind the two-step login (INU-6), except the consent page opened from an email link (INU-59). */
export function Routes() {
  const [hash, setHash] = useState(() => window.location.hash)

  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])

  // One Supabase client for login and data, so the food base uses the signed-in session.
  const { api, foods, patients, patient, plans, documents, measures, clinical, reports, consent, consentLink } = useMemo(() => {
    const config = readServerConfig(import.meta.env)
    if (!config)
      return { api: null, foods: null, patients: null, patient: null, plans: null, documents: null, measures: null, clinical: null, reports: null, consent: null, consentLink: null }
    const client = supabase(config)
    return {
      api: supabaseAuth(client),
      foods: supabaseFoodsRepository(client),
      patients: supabasePatientsRepository(client),
      patient: supabasePatientRepository(client),
      reports: supabaseReportsRepository(client),
      clinical: supabaseClinicalRepository(client),
      measures: supabaseMeasureRepository(client),
      plans: supabasePlanRepository(client),
      documents: supabaseDocumentRepository(client),
      consent: supabaseConsentRepository(client),
      consentLink: supabaseConsentLinkRepository(client),
    }
  }, [])

  const [newReports, setNewReports] = useState(0)
  const countReports = useCallback((n: number) => setNewReports(n), [])

  const section =
    hash === '#/alimentos' ? 'alimentos' : hash === '#/documentos' ? 'documentos' : hash === '#/reports' ? 'reports' : 'pacientes'
  const open = readPatientRoute(hash)

  // The consent page is the one page without login: a patient opens it from the email's link (INU-59).
  const consentToken = readConsentRoute(hash)
  if (consentToken !== null) return <ConsentPage token={consentToken} repository={consentLink} />

  return (
    <App api={api}>
      {(session) => (
        <Shell current={section} name={session.name} signOut={session.signOut} badges={{ reports: newReports }}>
          <NewReportsCounter repository={reports} hash={hash} onCount={countReports} />
          {section === 'alimentos' ? (
            <FoodsPage repository={foods} />
          ) : section === 'documentos' ? (
            <LibraryPage repository={documents} />
          ) : section === 'reports' ? (
            <ReportsPage repository={reports} onCount={countReports} />
          ) : open ? (
            <PatientPage key={open.id} id={open.id} tab={open.tab} repository={patient} plans={plans} documents={documents} measures={measures} clinical={clinical} consent={consent} professional={session.name} />
          ) : (
            <PatientsPage repository={patients} />
          )}
        </Shell>
      )}
    </App>
  )
}
