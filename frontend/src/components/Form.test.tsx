import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import Button from './Button.tsx'
import Form from './Form.tsx'

function deferred() {
  let resolve = () => {}
  const promise = new Promise<void>((done) => (resolve = done))
  return { promise, resolve }
}

describe('doppio invio', () => {
  it('un modulo in salvataggio non si invia di nuovo, né col pulsante né con Invio', async () => {
    const { promise, resolve } = deferred()
    const onSubmit = vi.fn(() => promise)
    render(
      <Form onSubmit={onSubmit} aria-label="prova">
        <Button type="submit">Aggiungi</Button>
      </Form>,
    )
    const button = screen.getByRole('button', { name: 'Aggiungi' })
    await userEvent.click(button)
    fireEvent.submit(screen.getByRole('form'))
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(button).toBeDisabled()
    resolve()
    await vi.waitFor(() => expect(button).toBeEnabled())
  })

  it('un pulsante con un\'azione in corso non la ripete', async () => {
    const { promise } = deferred()
    const onClick = vi.fn(() => promise)
    render(<Button onClick={onClick}>Scollega</Button>)
    await userEvent.dblClick(screen.getByRole('button'))
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
