import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { taxService } from '../api/tax.service.ts'
import { SnackbarProvider } from './Snackbar.tsx'
import F24RateDialog from './F24RateDialog.tsx'

const rows = [
  { id: 1, label: 'INPS 2026', principal: 831.98, interest: 9.73, interestManual: false, paid: false },
  { id: 2, label: 'Imposta 2026', principal: 598.36, interest: 7, interestManual: false, paid: false },
]

async function open() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SnackbarProvider>
        <F24RateDialog label="x" number={5} dueDate="2026-10-16" rows={rows} />
      </SnackbarProvider>
    </QueryClientProvider>,
  )
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Modifica importo x' }))
  return { user, principal: screen.getAllByLabelText(/Capitale/)[0]!, interest: screen.getAllByLabelText(/Interessi \(/)[0]! }
}

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('F24RateDialog', () => {
  it('nuovo capitale: interessi ricalcolati (900 alla quinta rata: 10,53), si salva solo la riga cambiata', async () => {
    const save = vi.spyOn(taxService, 'editInstallmentRate').mockResolvedValue()
    const { user, principal, interest } = await open()
    await user.clear(principal)
    await user.type(principal, '900')
    expect(interest).toHaveValue('10,53')
    expect(screen.getByText(/910,53/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Salva' }))
    expect(save).toHaveBeenCalledWith([{ id: 1, principal: 900, interest: 10.53, interestManual: false }])
  })

  it('interesse scritto a mano resta anche cambiando il capitale, e si può tornare al calcolo', async () => {
    const save = vi.spyOn(taxService, 'editInstallmentRate').mockResolvedValue()
    const { user, principal, interest } = await open()
    await user.clear(interest)
    await user.type(interest, '12')
    await user.clear(principal)
    await user.type(principal, '900')
    expect(interest).toHaveValue('12')
    await user.click(screen.getByRole('button', { name: 'Torna al calcolo' }))
    expect(interest).toHaveValue('10,53')
    await user.clear(interest)
    await user.type(interest, '12')
    await user.click(screen.getByRole('button', { name: 'Salva' }))
    expect(save).toHaveBeenCalledWith([{ id: 1, principal: 900, interest: 12, interestManual: true }])
  })
})
