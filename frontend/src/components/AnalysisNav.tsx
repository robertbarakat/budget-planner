import { NavLink } from 'react-router'
import { paths } from '../paths.ts'
import './TaxNav.css'

const tabs = [
  { to: paths.cashFlow, label: 'Flusso di cassa', end: true },
  { to: paths.statistics, label: 'Statistiche', end: false },
  { to: paths.aiAnalysis, label: 'Analisi IA', end: false },
] as const

/** Schede della sezione Analisi: stesso aspetto delle schede delle tasse. */
export default function AnalysisNav() {
  return (
    <nav className="tax-nav analysis-nav" aria-label="Sezioni di analisi">
      {tabs.map((tab) => (
        <NavLink key={tab.to} to={tab.to} end={tab.end} className="tax-nav__tab">
          {tab.label}
        </NavLink>
      ))}
    </nav>
  )
}
