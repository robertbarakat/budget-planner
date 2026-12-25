import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '../api/api-error.ts'
import { taxService } from '../api/tax.service.ts'
import TaxSyncBanner from '../components/TaxSyncBanner.tsx'
import type { TaxSnapshot } from './tax-sync.ts'
import { runTaxSync } from './use-tax-sync.ts'

// Una rata senza scadenza: c'è sempre qualcosa da scrivere.
const snapshot = (version = 'v1'): TaxSnapshot => ({
  version, deadlines: [], credits: [], closed_months: [], incomes: [], forecast: [], roles: {}, tax_entries: [],
  parameters: [{ id: 1, year: 2027, activity_start_year: 2027, profitability_coefficient: 67, inps_rate: 26.07, substitute_tax_rate: 15, is_startup: false, has_other_pension_coverage: false, created_at: '', first_advance_due_date: '2027-06-30', second_advance_due_date: '2027-11-30', first_advance_method: 'historic', second_advance_method: 'forecast', substitute_tax_first_advance_percent: 50, substitute_tax_second_advance_percent: 50, inps_first_advance_percent: 50, inps_second_advance_percent: 50 }],
  installments: [{ id: 5, plan_id: 1, number: 1, due_date: '2027-06-30', amount: 10, principal: 10, interest: 0, is_interest_manual: false, is_principal_manual: false, tax_type: 'inps', reference_year: 2027, created_at: '' }],
})
const settled = (): TaxSnapshot => ({ ...snapshot(), installments: [] })

const setOnline = (value: boolean) => Object.defineProperty(navigator, 'onLine', { configurable: true, value })
beforeEach(() => { vi.restoreAllMocks(); setOnline(true) })
afterEach(() => setOnline(true))

describe('runTaxSync', () => {
  it('niente differenze: nessuna scrittura', async () => {
    vi.spyOn(taxService, 'getSnapshot').mockResolvedValue(settled())
    const write = vi.spyOn(taxService, 'syncTaxes').mockResolvedValue()
    expect(await runTaxSync(2027)).toBe(false)
    expect(write).not.toHaveBeenCalled()
  })
  it('lettura fallita: nessuna scrittura', async () => {
    vi.spyOn(taxService, 'getSnapshot').mockRejectedValue(new AppError('network'))
    const write = vi.spyOn(taxService, 'syncTaxes').mockResolvedValue()
    await expect(runTaxSync(2027)).rejects.toBeInstanceOf(AppError)
    expect(write).not.toHaveBeenCalled()
  })
  it('dati cambiati da un\'altra scheda durante il calcolo: rilegge e ricalcola', async () => {
    vi.spyOn(taxService, 'getSnapshot').mockResolvedValueOnce(snapshot('v1')).mockResolvedValueOnce(snapshot('v2'))
    const write = vi.spyOn(taxService, 'syncTaxes').mockRejectedValueOnce(new AppError('unknown', '40001')).mockResolvedValueOnce()
    expect(await runTaxSync(2027)).toBe(true)
    expect(write.mock.calls.map((c) => c[0])).toEqual(['v1', 'v2'])
  })
  it('un rifiuto diverso non si ripete', async () => {
    vi.spyOn(taxService, 'getSnapshot').mockResolvedValue(snapshot())
    const write = vi.spyOn(taxService, 'syncTaxes').mockRejectedValue(new AppError('invalid', '22023'))
    await expect(runTaxSync(2027)).rejects.toMatchObject({ code: '22023' })
    expect(write).toHaveBeenCalledTimes(1)
  })
})

function Page() {
  const m = useMutation({ mutationFn: async () => 1 })
  return <><TaxSyncBanner /><button onClick={() => { m.mutate(); m.mutate(); m.mutate() }}>salva</button></>
}
const setup = () => render(<QueryClientProvider client={new QueryClient()}><Page /></QueryClientProvider>)

describe('TaxSyncBanner', () => {
  it('ricalcola all\'apertura e, dopo tre salvataggi ravvicinati, una volta sola', async () => {
    const read = vi.spyOn(taxService, 'getSnapshot').mockResolvedValue(settled())
    setup()
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    await userEvent.click(screen.getByRole('button', { name: 'salva' }))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    await act(() => new Promise((r) => setTimeout(r, 600)))
    expect(read).toHaveBeenCalledTimes(2)
    expect(screen.queryByText(/non aggiornati/)).not.toBeInTheDocument()
  })
  it('se fallisce lo dice e «Riprova» funziona', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const read = vi.spyOn(taxService, 'getSnapshot').mockRejectedValueOnce(new AppError('network')).mockResolvedValue(settled())
    setup()
    await userEvent.click(await screen.findByRole('button', { name: 'Riprova' }, { timeout: 2000 }))
    await waitFor(() => expect(screen.queryByText(/non aggiornati/)).not.toBeInTheDocument())
    expect(read).toHaveBeenCalledTimes(2)
  })
  it('senza rete non parte; quando torna sì', async () => {
    const read = vi.spyOn(taxService, 'getSnapshot').mockResolvedValue(settled())
    setOnline(false)
    setup()
    await act(() => new Promise((r) => setTimeout(r, 600)))
    expect(read).not.toHaveBeenCalled()
    setOnline(true)
    act(() => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
  })
})
