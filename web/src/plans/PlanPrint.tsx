import { createPortal } from 'react-dom'
import type { PrintPlan } from './print'

/**
 * The plan as it prints (INU-52). Hidden on screen; when printing, it is the only thing on the page, and the
 * browser's print dialog saves it as a PDF. Nothing leaves the browser.
 */
export function PlanPrint({ plan }: { plan: PrintPlan }) {
  return createPortal(
    <article className="plan-print" aria-hidden="true">
      <header className="print-head">
        <p className="print-brand">{__APP_NAME__}</p>
        <h1>{plan.title}</h1>
        <p>Plano de {plan.period}</p>
      </header>

      {plan.note && (
        <section className="print-note">
          <h2>Indicações</h2>
          <p>{plan.note}</p>
        </section>
      )}

      {plan.meals.length === 0 ? (
        <p>Este plano ainda não tem refeições.</p>
      ) : (
        plan.meals.map((m) => (
          <section key={m.key} className="print-meal">
            <h2>
              {m.name}
              {m.time && <span className="print-time"> · {m.time}</span>}
            </h2>
            <ul>
              {m.lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
            {m.values && <p className="print-values">{m.values}</p>}
          </section>
        ))
      )}

      <footer className="print-foot">
        <div className="print-sign">
          <span className="print-line" />
          <span>{plan.professional ?? 'Nutricionista'}</span>
        </div>
        <p>{plan.date}</p>
        {plan.source && <p className="print-source">{plan.source}</p>}
      </footer>
    </article>,
    document.body,
  )
}
