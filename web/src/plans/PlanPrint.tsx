import { createPortal } from 'react-dom'
import '@fontsource/nunito/400.css'
import '@fontsource/nunito/700.css'
import '@fontsource/nunito/800.css'
import type { PrintPlan } from './print'
import { MealIconMark, PlanLogo } from './printIcons'

/**
 * The plan PDF (INU-52), with the layout of the "Plano alimentar" template and of the documents for the patients
 * (INU-83, INU-114): a cream cover; then white pages with "O teu dia", one card per meal, and her note at the end,
 * with the logo at the top and her contacts and the page number at the foot of each. Hidden on screen; when printing,
 * it is the only thing on the page, and the browser's print dialog saves it as a PDF. Nothing leaves the browser: the
 * font is served with the website.
 */
export function PlanPrint({ plan }: { plan: PrintPlan }) {
  return createPortal(
    <article className="plan-print" aria-hidden="true">
      <section className="print-cover">
        <PlanLogo />
        <p className="print-kicker">Nutrição</p>
        <h1>Plano alimentar</h1>
        <dl className="print-facts">
          <div className="print-fact-patient">
            <dt>Para</dt>
            <dd>{plan.patient}</dd>
          </div>
          <div className="print-fact-date">
            <dt>Data</dt>
            <dd>{plan.date}</dd>
          </div>
          {plan.nextConsult && (
            <div className="print-fact-next">
              <dt>Próxima consulta</dt>
              <dd>{plan.nextConsult}</dd>
            </div>
          )}
        </dl>
        <div className="print-message">
          <h2>Este plano foi feito para ti</h2>
          <p>Usa-o como guia, não como regra rígida. Qualquer dúvida, fala comigo: vamos ajustá-lo juntas.</p>
        </div>
        <div className="print-cover-foot">
          {plan.signature && <p className="print-cover-name">{plan.signature}</p>}
          {plan.contacts && <p>{plan.contacts}</p>}
        </div>
      </section>

      {/* Fixed, so the browser repeats them on every page (the cover paints over them). The table's header and footer
          keep their room free, and the page number comes from the @page rule in the styles. */}
      <div className="print-header">
        <PlanLogo />
        <span>Plano alimentar</span>
      </div>
      <p className="print-footer">{plan.footer}</p>
      <table className="print-frame">
        <thead>
          <tr>
            <td>
              <div className="print-header-room" />
            </td>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <section className="print-day">
                <h2>O teu dia</h2>
                {plan.meals.length === 0 ? (
                  <p>Este plano ainda não tem refeições.</p>
                ) : (
                  plan.meals.map((m) => (
                    <section key={m.key} className="print-meal">
                      <div className="print-meal-side">
                        {m.time && <span className="print-time">{m.time}</span>}
                        <MealIconMark icon={m.icon} />
                      </div>
                      <div className="print-meal-body">
                        <h3>{m.name}</h3>
                        <ul>
                          {m.lines.map((l, i) => (
                            <li key={i}>{l}</li>
                          ))}
                        </ul>
                        {m.values && <p className="print-values">{m.values}</p>}
                      </div>
                    </section>
                  ))
                )}
                {plan.source && <p className="print-source">{plan.source}</p>}
              </section>

              {plan.note && (
                <section className="print-note">
                  <h2>Nota da tua nutricionista</h2>
                  <p>{plan.note}</p>
                  {plan.signature && <p className="print-sign">{plan.signature}</p>}
                </section>
              )}
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td>
              <div className="print-footer-room" />
            </td>
          </tr>
        </tfoot>
      </table>
    </article>,
    document.body,
  )
}
