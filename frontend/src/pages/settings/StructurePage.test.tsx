import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { classificationService } from '../../api/classification.service.ts'
import { recurrencesService } from '../../api/recurrences.service.ts'
import { SnackbarProvider } from '../../components/Snackbar.tsx'
import StructurePage from './StructurePage.tsx'

type Area = Awaited<ReturnType<typeof classificationService.macroAreas.list>>[number]
type Item = Awaited<ReturnType<typeof classificationService.budgetItems.list>>[number]
type Category = Awaited<ReturnType<typeof classificationService.categories.list>>[number]

const area = (id: number, name: string, is_professional = false): Area => ({ id, name, sort_order: id, archived: false, is_professional }) as Area
const item = (id: number, macro_area_id: number, name: string, kind: 'expense' | 'income' = 'expense'): Item =>
  ({ id, macro_area_id, name, kind, sort_order: id, archived: false, tax_role: null }) as Item
const category = (id: number, budget_item_id: number, name: string): Category => ({ id, budget_item_id, name, sort_order: id, archived: false }) as Category

function setup() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SnackbarProvider>
        <MemoryRouter>
          <StructurePage />
        </MemoryRouter>
      </SnackbarProvider>
    </QueryClientProvider>,
  )
}

/** Apre il nodo con quel nome. */
const open = async (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(await screen.findByRole('button', { name: new RegExp(`^${name}`) }))

describe('StructurePage', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(classificationService.macroAreas, 'list').mockResolvedValue([area(1, 'Casa'), area(2, 'Lavoro'), area(3, 'Ricavi', true), area(4, 'Studio')])
    vi.spyOn(classificationService.budgetItems, 'list').mockResolvedValue([item(1, 1, 'Utenze'), item(2, 2, 'Clienti vari', 'income'), item(3, 4, 'Strumenti')])
    vi.spyOn(classificationService.categories, 'list').mockResolvedValue([category(1, 1, 'Luce')])
    vi.spyOn(recurrencesService, 'listRecurrences').mockResolvedValue([])
  })

  it('mostra i tre livelli aprendo un nodo alla volta', async () => {
    const user = userEvent.setup()
    setup()
    await screen.findByRole('button', { name: /^Casa/ })
    expect(screen.queryByText('Utenze')).not.toBeInTheDocument()
    await open(user, 'Casa')
    expect(screen.queryByText('Luce')).not.toBeInTheDocument()
    await open(user, 'Utenze')
    expect(screen.getByText('Luce')).toBeInTheDocument()
  })

  it('separa uscite ed entrate', async () => {
    const user = userEvent.setup()
    setup()
    await screen.findByRole('button', { name: /^Casa/ })
    expect(screen.queryByRole('button', { name: /^Lavoro/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Entrate' }))
    expect(screen.getByRole('button', { name: /^Lavoro/ })).toBeInTheDocument()
  })

  it('rinomina una categoria dal menu delle azioni', async () => {
    const update = vi.spyOn(classificationService.categories, 'update').mockResolvedValue(category(1, 1, 'Energia'))
    const user = userEvent.setup()
    setup()
    await open(user, 'Casa')
    await open(user, 'Utenze')
    await user.click(screen.getByRole('button', { name: 'Azioni per Luce' }))
    await user.click(screen.getByRole('menuitem', { name: 'Rinomina' }))
    const field = screen.getByRole('textbox', { name: 'Nome di Luce' })
    expect(field).toHaveFocus()
    await user.clear(field)
    await user.type(field, 'Energia{Enter}')
    await waitFor(() => expect(update).toHaveBeenCalledWith(1, { name: 'Energia' }))
  })

  it('archivia una voce', async () => {
    const archive = vi.spyOn(classificationService.budgetItems, 'archive').mockResolvedValue(item(1, 1, 'Utenze'))
    const user = userEvent.setup()
    setup()
    await open(user, 'Casa')
    await user.click(screen.getByRole('button', { name: 'Azioni per Utenze' }))
    await user.click(screen.getByRole('menuitem', { name: 'Archivia' }))
    await waitFor(() => expect(archive).toHaveBeenCalledWith(1))
  })

  it('sposta una voce in un gruppo adatto, avvisando per i ricavi professionali', async () => {
    const update = vi.spyOn(classificationService.budgetItems, 'update').mockResolvedValue(item(2, 3, 'Clienti vari', 'income'))
    const user = userEvent.setup()
    setup()
    await user.click(await screen.findByRole('button', { name: 'Entrate' }))
    await open(user, 'Lavoro')
    await user.click(screen.getByRole('button', { name: 'Azioni per Clienti vari' }))
    await user.click(screen.getByRole('menuitem', { name: 'Sposta' }))
    const confirm = screen.getByRole('button', { name: 'Sposta' })
    expect(confirm).toBeDisabled()
    // Un'entrata non va in un gruppo di sole spese.
    expect(screen.queryByRole('option', { name: 'Casa' })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByRole('combobox'), 'Ricavi')
    expect(screen.getByText(/entra nei ricavi professionali/)).toBeInTheDocument()
    await user.click(confirm)
    await waitFor(() => expect(update).toHaveBeenCalledWith(2, { macro_area_id: 3, sort_order: 0 }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('per una voce di uscita non propone ricavi professionali né gruppi di sole entrate', async () => {
    const user = userEvent.setup()
    setup()
    await open(user, 'Casa')
    await user.click(screen.getByRole('button', { name: 'Azioni per Utenze' }))
    await user.click(screen.getByRole('menuitem', { name: 'Sposta' }))
    expect(screen.getByRole('option', { name: 'Studio' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Lavoro' })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Ricavi' })).not.toBeInTheDocument()
  })

  it('sposta una categoria in un\'altra voce dello stesso tipo', async () => {
    const move = vi.spyOn(classificationService, 'moveCategoryToBudgetItem').mockResolvedValue()
    const user = userEvent.setup()
    setup()
    await open(user, 'Casa')
    await open(user, 'Utenze')
    await user.click(screen.getByRole('button', { name: 'Azioni per Luce' }))
    await user.click(screen.getByRole('menuitem', { name: 'Sposta' }))
    expect(screen.queryByRole('option', { name: 'Clienti vari' })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByRole('combobox'), 'Strumenti')
    expect(screen.getByText(/resta senza categorie/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sposta' }))
    await waitFor(() => expect(move).toHaveBeenCalledWith(1, 3))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('non archivia una categoria usata da una ricorrenza in corso', async () => {
    vi.spyOn(recurrencesService, 'listRecurrences').mockResolvedValue([{ id: 1, name: 'Rata', category_id: 1, end_date: null, archived: false }] as never)
    const archive = vi.spyOn(classificationService.categories, 'archive')
    const user = userEvent.setup()
    setup()
    await open(user, 'Casa')
    await open(user, 'Utenze')
    await user.click(screen.getByRole('button', { name: 'Azioni per Luce' }))
    await user.click(screen.getByRole('menuitem', { name: 'Archivia' }))
    expect(await screen.findByText(/usata dalla ricorrenza «Rata»/)).toBeInTheDocument()
    expect(archive).not.toHaveBeenCalled()
  })

  it.each([
    ['Utenze', /^Voce usata dalle ricorrenze «Rata», «Gas»/],
    ['Casa', /^Gruppo usato dalle ricorrenze «Rata», «Gas»/],
  ])('non archivia %s con ricorrenze in corso e le nomina', async (name, message) => {
    const rata = { budget_item_id: 1, category_id: 1, end_date: null, archived: false }
    vi.spyOn(recurrencesService, 'listRecurrences').mockResolvedValue([{ ...rata, id: 1, name: 'Rata' }, { ...rata, id: 2, name: 'Gas' }] as never)
    const items = vi.spyOn(classificationService.budgetItems, 'archive')
    const areas = vi.spyOn(classificationService.macroAreas, 'archive')
    const user = userEvent.setup()
    setup()
    await open(user, 'Casa')
    await user.click(screen.getByRole('button', { name: `Azioni per ${name}` }))
    await user.click(screen.getByRole('menuitem', { name: 'Archivia' }))
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(items).not.toHaveBeenCalled()
    expect(areas).not.toHaveBeenCalled()
  })
})
