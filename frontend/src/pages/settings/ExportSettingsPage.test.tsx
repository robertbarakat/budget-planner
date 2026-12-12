import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { accountsService } from '../../api/accounts.service.ts'
import { budgetService } from '../../api/budget.service.ts'
import { classificationService } from '../../api/classification.service.ts'
import { transactionsService } from '../../api/transactions.service.ts'
import { exportService } from '../../api/export.service.ts'
import { renderApp } from '../../test-render.tsx'

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(exportService, 'firstDataYear').mockResolvedValue(2024)
  // Dati dell'anno vuoti: qui conta solo l'esito dell'invio.
  vi.spyOn(budgetService, 'listEntries').mockResolvedValue([])
  vi.spyOn(budgetService, 'listClosedMonths').mockResolvedValue([])
  vi.spyOn(transactionsService, 'listForYear').mockResolvedValue([])
  vi.spyOn(accountsService, 'listOpeningBalances').mockResolvedValue([])
  vi.spyOn(accountsService.accounts, 'list').mockResolvedValue([])
  vi.spyOn(classificationService.macroAreas, 'list').mockResolvedValue([])
  vi.spyOn(classificationService.budgetItems, 'list').mockResolvedValue([])
  vi.spyOn(classificationService.categories, 'list').mockResolvedValue([])
})

describe('ExportSettingsPage', () => {
  it('mostra spiegazione, anno corrente preselezionato e anni da 2024 all\'anno prossimo', async () => {
    renderApp('/settings/export')
    const year = new Date().getFullYear()
    expect(await screen.findByRole('heading', { level: 1, name: 'Export' })).toBeInTheDocument()
    expect(screen.getByText(/va creato prima a mano/)).toBeInTheDocument()
    const select = screen.getByRole('combobox', { name: 'Anno' })
    expect(select).toHaveValue(String(year))
    await waitFor(() => expect(screen.getAllByRole('option').map((o) => o.textContent)).toContain('2024'))
    expect(screen.getAllByRole('option')[0]).toHaveTextContent(String(year + 1))
    expect(screen.getByRole('button', { name: 'Esporta su Google Drive' })).toBeEnabled()
  })

  it('al successo mostra il link al foglio, in una nuova scheda', async () => {
    vi.spyOn(exportService, 'exportYear').mockResolvedValue({ name: 'Budget Planner 2026', url: 'https://docs.google.com/spreadsheets/d/x' })
    renderApp('/settings/export')
    await userEvent.click(await screen.findByRole('button', { name: 'Esporta su Google Drive' }))
    const link = await screen.findByRole('link', { name: /Budget Planner 2026/ })
    expect(link).toHaveAttribute('href', 'https://docs.google.com/spreadsheets/d/x')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('all\'errore mostra il messaggio del server', async () => {
    vi.spyOn(exportService, 'exportYear').mockRejectedValue(new Error('Il foglio non esiste.'))
    renderApp('/settings/export')
    await userEvent.click(await screen.findByRole('button', { name: 'Esporta su Google Drive' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Export non riuscito: Il foglio non esiste.')
    // L'errore sta solo nella pagina: nessun doppione alla snackbar.
    expect(screen.getAllByText(/Il foglio non esiste/)).toHaveLength(1)
  })
})
