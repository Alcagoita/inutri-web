import { useCallback, useEffect, useMemo, useState } from 'react'
import { App } from './App'
import { supabaseAuth } from './auth/supabaseAuth'
import { FoodsPage } from './foods/FoodsPage'
import { PatientPage } from './patients/PatientPage'
import { PatientsPage } from './patients/PatientsPage'
import { supabasePatientRepository } from './patients/patientRepository'
import { supabasePatientsRepository } from './patients/repository'
import { Shell, type Section } from './Shell'
import { supabaseFoodsRepository } from './foods/repository'
import { readServerConfig, supabase } from './server'
import { readPatientRoute } from './patients/summary'
import { NewReportsCounter, ReportsPage } from './reports/ReportsPage'
import { supabaseReportsRepository } from './reports/repository'
import { supabaseClinicalRepository } from './clinical/repository'
import { supabaseNeedsRepository } from './needs/repository'
import { supabaseConsultRepository } from './consults/repository'
import { supabaseMeasureRepository } from './measures/repository'
import { supabasePlanRepository } from './plans/repository'
import { LibraryPage } from './documents/LibraryPage'
import { supabaseDocumentRepository } from './documents/repository'
import { ConsentPage } from './consent/ConsentPage'
import { readConsentRoute } from './consent/model'
import { supabaseConsentLinkRepository, supabaseConsentRepository } from './consent/repository'
import { PrivacyFooter, PrivacyPage } from './privacy/PrivacyPage'
import { PRIVACY_HREF } from './privacy/policy'
import { supabaseDataRequestsRepository } from './privacy/repository'
import { AgendaPage, SETTINGS_HREF } from './agenda/AgendaPage'
import { AgendaSettings } from './agenda/AgendaSettings'
import { HOURS_HREF, OpenHoursPage } from './agenda/OpenHoursPage'
import { WAITLIST_HREF, WaitlistPage } from './agenda/WaitlistPage'
import { supabaseAgendaRepository } from './agenda/repository'
import { BookingPage } from './booking/BookingPage'
import { BookingConfirmPage } from './booking/BookingConfirmPage'
import { readBookingRoute } from './booking/model'
import { supabaseBookingRepository } from './booking/repository'
import { ProfilePage } from './profile/ProfilePage'
import { supabaseProfileRepository } from './profile/repository'

/** The website's pages, by address hash. Every page sits behind the two-step login (INU-6), except the consent page opened from an email link (INU-59), the public booking page (INU-98) and the privacy policy (INU-22). */
export function Routes() {
  const [hash, setHash] = useState(() => window.location.hash)

  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])

  // One Supabase client for login and data, so the food base uses the signed-in session.
  const { api, foods, patients, patient, plans, documents, measures, clinical, consults, needs, reports, consent, consentLink, dataRequests, agenda, profile, booking } = useMemo(() => {
    const config = readServerConfig(import.meta.env)
    if (!config)
      return {
        api: null, foods: null, patients: null, patient: null, plans: null, documents: null, measures: null,
        clinical: null, consults: null, needs: null, reports: null, consent: null, consentLink: null, dataRequests: null, agenda: null, profile: null, booking: null,
      }
    const client = supabase(config)
    return {
      api: supabaseAuth(client),
      foods: supabaseFoodsRepository(client),
      patients: supabasePatientsRepository(client),
      patient: supabasePatientRepository(client),
      reports: supabaseReportsRepository(client),
      clinical: supabaseClinicalRepository(client),
      consults: supabaseConsultRepository(client),
      needs: supabaseNeedsRepository(client),
      measures: supabaseMeasureRepository(client),
      plans: supabasePlanRepository(client),
      documents: supabaseDocumentRepository(client),
      consent: supabaseConsentRepository(client),
      consentLink: supabaseConsentLinkRepository(client),
      dataRequests: supabaseDataRequestsRepository(client),
      agenda: supabaseAgendaRepository(client),
      profile: supabaseProfileRepository(client),
      booking: supabaseBookingRepository(client),
    }
  }, [])

  const [newReports, setNewReports] = useState(0)
  const countReports = useCallback((n: number) => setNewReports(n), [])

  const open = readPatientRoute(hash)
  const section = readSection(hash, open !== null)

  // The consent page has no login: a patient opens it from the email's link (INU-59).
  const consentToken = readConsentRoute(hash)
  if (consentToken !== null)
    return (
      <>
        <ConsentPage token={consentToken} repository={consentLink} />
        <PrivacyFooter />
      </>
    )
  // The public booking page: anyone asks for a consult without the app (INU-98).
  const bookingRoute = readBookingRoute(hash)
  if (bookingRoute)
    return (
      <>
        {bookingRoute.token === null ? (
          <BookingPage key={bookingRoute.slug} slug={bookingRoute.slug} repository={booking} />
        ) : (
          <BookingConfirmPage key={bookingRoute.token} slug={bookingRoute.slug} token={bookingRoute.token} repository={booking} />
        )}
        <PrivacyFooter />
      </>
    )
  // The privacy policy is open without login too: patients reach it from the consent and booking pages (INU-22).
  if (hash === PRIVACY_HREF) return <PrivacyPage />

  return (
    <>
    <App api={api}>
      {(session) => (
        <Shell current={section} name={session.name} signOut={session.signOut} badges={{ reports: newReports }}>
          <NewReportsCounter repository={reports} hash={hash} onCount={countReports} />
          {section === 'alimentos' ? (
            <FoodsPage repository={foods} />
          ) : section === 'documentos' ? (
            <LibraryPage repository={documents} />
          ) : section === 'perfil' ? (
            <ProfilePage repository={profile} />
          ) : section === 'reports' ? (
            <ReportsPage repository={reports} onCount={countReports} />
          ) : section === 'agenda' ? (
            hash === SETTINGS_HREF ? (
              <AgendaSettings repository={agenda} />
            ) : hash === HOURS_HREF ? (
              <OpenHoursPage repository={agenda} />
            ) : hash === WAITLIST_HREF ? (
              <WaitlistPage repository={agenda} />
            ) : (
              <AgendaPage repository={agenda} />
            )
          ) : open ? (
            <PatientPage key={open.id} id={open.id} tab={open.tab} repository={patient} plans={plans} documents={documents} measures={measures} clinical={clinical} consults={consults} needs={needs} consent={consent} dataRequests={dataRequests} professional={session.name} profile={profile} />
          ) : (
            <PatientsPage repository={patients} />
          )}
        </Shell>
      )}
    </App>
    <PrivacyFooter />
    </>
  )
}

/** The section of an address: the agenda is the home page (INU-95); patient pages belong to "Pacientes". */
export function readSection(hash: string, patientPage: boolean): Section {
  if (hash === '#/alimentos') return 'alimentos'
  if (hash === '#/documentos') return 'documentos'
  if (hash === '#/reports') return 'reports'
  if (hash === '#/perfil') return 'perfil'
  if (hash.startsWith('#/pacientes') || patientPage) return 'pacientes'
  return 'agenda'
}
