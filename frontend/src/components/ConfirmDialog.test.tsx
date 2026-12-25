import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import ConfirmDialog from './ConfirmDialog.tsx'

function Page() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Inevaso</button>
      <ConfirmDialog open={open} onOpenChange={setOpen} title="Sicuro?" description="Prova" confirmLabel="Sì" onConfirm={() => {}} />
    </>
  )
}

describe('ConfirmDialog senza trigger', () => {
  it('chiusa con Esc riporta il fuoco sul pulsante che l\'ha aperta', async () => {
    const user = userEvent.setup()
    render(<Page />)
    const button = screen.getByRole('button', { name: 'Inevaso' })
    await user.click(button)
    await screen.findByRole('alertdialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(button).toHaveFocus())
  })
})
