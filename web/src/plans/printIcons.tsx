import type { ReactNode } from 'react'
import type { MealIcon } from './print'

/** The watermelon slice, as in the app's icon (`ic_launcher_foreground`): rind green, so it reads on cream and white. */
export function PlanLogo() {
  return (
    <svg className="print-logo" viewBox="2 9 24 13" aria-hidden="true">
      <path d="M3 10 A11 11 0 0 0 25 10 Z" fill="#DDEFC8" />
      <path d="M3 10 A11 11 0 0 0 25 10" fill="none" stroke="#1F5135" strokeWidth="2" />
      <circle cx="10" cy="14" r="1.3" fill="#2E2A26" />
      <circle cx="14" cy="17" r="1.3" fill="#2E2A26" />
      <circle cx="18" cy="14" r="1.3" fill="#2E2A26" />
    </svg>
  )
}

// Drawn here, so nothing is fetched from outside.
const SHAPES: Record<MealIcon, ReactNode> = {
  sun: (
    <>
      <circle cx="12" cy="12" r="4.5" fill="currentColor" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" />
    </>
  ),
  apple: (
    <>
      <path
        d="M12 8c-1.6-1.2-3.2-1.5-4.6-1C5 7.8 4 10.2 4.3 13c.4 3.7 2.7 7.5 5 7.5 1.1 0 1.7-.6 2.7-.6s1.6.6 2.7.6c2.3 0 4.6-3.8 5-7.5.3-2.8-.7-5.2-3.1-6-1.4-.5-3-.2-4.6 1Z"
        fill="currentColor"
      />
      <path d="M12 7c0-2 .8-3.5 2.5-4.5" />
    </>
  ),
  plate: (
    <>
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" />
      <path d="M2 5v3.5M2 8.5v10.5M22 19V5c-1.5 1.5-1.5 5-1.5 8H22" />
    </>
  ),
  cookie: (
    <>
      <path d="M12 2.5a9.5 9.5 0 1 0 9.5 9.5 4 4 0 0 1-4.7-4.7A4 4 0 0 1 12 2.5Z" fill="currentColor" />
      <g className="print-icon-holes" stroke="none">
        <circle cx="8.5" cy="9.5" r="1.4" />
        <circle cx="13" cy="13" r="1.4" />
        <circle cx="8.5" cy="15.5" r="1.4" />
        <circle cx="15" cy="17.5" r="1.2" />
      </g>
    </>
  ),
  moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z" fill="currentColor" />,
  cutlery: (
    <>
      <path d="M5 3v5a3 3 0 0 0 6 0V3M8 3v18" />
      <path d="M17 13V3c-2 1-3 3.5-3 6.5V13h3Zm0 0v8" />
    </>
  ),
}

export function MealIconMark({ icon }: { icon: MealIcon }) {
  return (
    <span className="print-icon" data-icon={icon}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {SHAPES[icon]}
      </svg>
    </span>
  )
}
