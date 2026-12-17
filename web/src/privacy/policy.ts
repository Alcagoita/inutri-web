// The privacy policy (INU-22): one place for the website's page. The app shows the same sections in its own voice
// (inutri, app/shared/.../Privacy.kt, PrivacyTexts.POLICY_SECTIONS).
// PROVISIONAL: example text until the lawyer's final text arrives (INU-56, point 6). Change the version with the text,
// here, in the app (CONSENT_VERSION) and in CONSENT_TEXT.
import { CONSENT_TEXT } from '../../../supabase/functions/_shared/consent'

export const PRIVACY_POLICY = {
  version: CONSENT_TEXT.version,
  provisional: true,
  title: 'Política de privacidade',
  sections: [
    {
      title: 'Quem trata os teus dados',
      text: 'A tua nutricionista é responsável pelos dados do teu acompanhamento. O website e a app servem só para esse acompanhamento.',
    },
    {
      title: 'Que dados guardamos',
      text:
        'O teu nome e contacto, os dados da primeira consulta e as notas das consultas, o plano alimentar, as medições (peso, perímetros, ' +
        'massa gorda e muscular), as doses de medicação que a tua nutricionista regista e, se usares a app, o feedback semanal. ' +
        'O peso, as medidas e a medicação são dados de saúde.',
    },
    {
      title: 'Para que servem',
      text:
        'Para a tua nutricionista preparar o teu plano e acompanhar a tua evolução. Não são usados para publicidade nem vendidos, ' +
        'e o serviço não dá conselhos médicos.',
    },
    {
      title: 'Onde ficam',
      text: 'Em servidores na União Europeia (Irlanda), protegidos. Os emails e as notificações nunca levam dados de saúde.',
    },
    { title: 'Quem vê', text: 'Só a tua nutricionista. A ficha clínica nunca é enviada para a app.' },
    {
      title: 'Quanto tempo ficam',
      text: 'O prazo de conservação vai ser definido com o jurista antes de o serviço ser usado com pacientes.',
    },
    {
      title: 'Os teus direitos',
      text:
        'Podes pedir para ver, corrigir ou apagar os teus dados, pedir uma cópia, e retirar o consentimento. Na app, os pedidos de cópia ' +
        'e de eliminação fazem-se em «Privacidade e os teus dados»; sem a app, fala com a tua nutricionista. ' +
        'Podes também apresentar queixa à Comissão Nacional de Proteção de Dados (CNPD).',
    },
  ],
} as const

export const PRIVACY_HREF = '#/privacidade'
