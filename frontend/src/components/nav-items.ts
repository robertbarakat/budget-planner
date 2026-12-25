import { paths } from '../paths.ts'

export interface NavItem {
  to: string
  label: string
  end: boolean
}

const home: NavItem = { to: paths.home, label: 'Home', end: true }
const transactions: NavItem = { to: paths.transactions, label: 'Movimenti', end: false }
const budget: NavItem = { to: paths.budget, label: 'Budget', end: false }
// "Analisi" raccoglie il flusso di cassa e le statistiche (due schede nella stessa sezione).
const analysis: NavItem = { to: paths.cashFlow, label: 'Analisi', end: false }
const tax: NavItem = { to: paths.tax, label: 'Tasse', end: false }
const accounts: NavItem = { to: paths.settingsAccounts, label: 'Conti', end: false }
const structure: NavItem = { to: paths.settingsStructure, label: 'Voci e categorie', end: false }
const recurrences: NavItem = { to: paths.settingsRecurrences, label: 'Ricorrenze', end: false }
const clients: NavItem = { to: paths.settingsClients, label: 'Clienti', end: false }
const exportItem: NavItem = { to: paths.settingsExport, label: 'Export', end: false }

/** Attività: lavoro con partita IVA, clienti e tasse. */
const businessItems: readonly NavItem[] = [clients, { ...tax, label: 'Tasse e contributi' }]
const manageItems: readonly NavItem[] = [accounts, structure, recurrences, exportItem]

/** Gruppi con titolo: barra laterale web e menu "Altro" del telefono. */
export const menuGroups: readonly { label: string; items: readonly NavItem[] }[] = [
  { label: 'Attività', items: businessItems },
  { label: 'Gestione', items: manageItems },
]

/** Barra laterale (web): voci raggruppate per scopo. */
export const navGroups: readonly { label?: string; items: readonly NavItem[] }[] = [{ items: [home, transactions, budget, analysis] }, ...menuGroups]

/** Barra inferiore (telefono): le cinque cose che si usano di più. */
export const mobileNavItems: readonly NavItem[] = [home, transactions, budget, analysis, tax]
