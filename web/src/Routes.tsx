import { useEffect, useMemo, useState } from 'react'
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
import { supabaseClinicalRepository } from './clinical/repository'
import { supabaseMeasureRepository } from './measures/repository'
import { supabasePlanRepository } from './plans/repository'
import { LibraryPage } from './documents/LibraryPage'
import { supabaseDocumentRepository } from './documents/repository'

/** The website's pages, by address hash. Every page sits behind the two-step login (INU-6): nothing shows before both steps are done. */
export function Routes() {
  const [hash, setHash] = useState(() => window.location.hash)

  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])

  // One Supabase client for login and data, so the food base uses the signed-in session.
  const { api, foods, patients, patient, plans, documents, measures, clinical } = useMemo(() => {
    const config = readServerConfig(import.meta.env)
    if (!config) return { api: null, foods: null, patients: null, patient: null, plans: null, documents: null, measures: null, clinical: null }
    const client = supabase(config)
    return {
      api: supabaseAuth(client),
      foods: supabaseFoodsRepository(client),
      patients: supabasePatientsRepository(client),
      patient: supabasePatientRepository(client),
      clinical: supabaseClinicalRepository(client),
      measures: supabaseMeasureRepository(client),
      plans: supabasePlanRepository(client),
      documents: supabaseDocumentRepository(client),
    }
  }, [])

  const section = hash === '#/alimentos' ? 'alimentos' : hash === '#/documentos' ? 'documentos' : 'pacientes'
  const open = readPatientRoute(hash)
  return (
    <App api={api}>
      {(session) => (
        <Shell current={section} name={session.name} signOut={session.signOut}>
          {section === 'alimentos' ? (
            <FoodsPage repository={foods} />
          ) : section === 'documentos' ? (
            <LibraryPage repository={documents} />
          ) : open ? (
            <PatientPage key={open.id} id={open.id} tab={open.tab} repository={patient} plans={plans} documents={documents} measures={measures} clinical={clinical} />
          ) : (
            <PatientsPage repository={patients} />
          )}
        </Shell>
      )}
    </App>
  )
}
