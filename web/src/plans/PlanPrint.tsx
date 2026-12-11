import { createPortal } from 'react-dom'
import '@fontsource/nunito/400.css'
import '@fontsource/nunito/700.css'
import '@fontsource/nunito/800.css'
import type { PrintPlan } from './print'

/**
 * The plan PDF (INU-52), with the design of the "Plano alimentar" template (INU-83): a cover, "O teu dia" with one
 * card per meal, and her note at the end, with her contacts at the foot of every page. Hidden on screen; when
 * printing, it is the only thing on the page, and the browser's print dialog saves it as a PDF. Nothing leaves the
 * browser: the font is served with the website.
 */
export function PlanPrint({ plan }: { plan: PrintPlan }) {
  return createPortal(
    <article className="plan-print" aria-hidden="true">
      {/* Fixed, so the browser repeats it at the foot of every page; the table's footer keeps its room free. */}
      <p className="print-footer">{plan.footer}</p>
      <table className="print-frame">
        <tbody>
          <tr>
            <td>
              <section className="print-cover">
                <p className="print-kicker">Nutrição</p>
                <h1>Plano alimentar</h1>
                <dl className="print-facts">
                  <div>
                    <dt>Para</dt>
                    <dd>{plan.patient}</dd>
                  </div>
                  <div>
                    <dt>Data</dt>
                    <dd>{plan.date}</dd>
                  </div>
                  {plan.nextConsult && (
                    <div>
                      <dt>Próxima consulta</dt>
                      <dd>{plan.nextConsult}</dd>
                    </div>
                  )}
                </dl>
                <div className="print-message">
                  <h2>Este plano foi feito para ti</h2>
                  <p>Usa-o como guia, não como regra rígida. Qualquer dúvida, fala comigo: vamos ajustando juntas.</p>
                </div>
              </section>

              <section className="print-day">
                <h2>O teu dia</h2>
                {plan.meals.length === 0 ? (
                  <p>Este plano ainda não tem refeições.</p>
                ) : (
                  plan.meals.map((m) => (
                    <section key={m.key} className="print-meal">
                      <div className="print-meal-side">
                        {m.time && <span className="print-time">{m.time}</span>}
                        <span className="print-dot" />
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
                  <h2>Nota da nutricionista</h2>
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
