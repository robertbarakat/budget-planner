import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderApp } from '../test-render.tsx'

describe('SideNav', () => {
  it('ha le voci raggruppate (uso quotidiano, attività, gestione) e segna quella attiva', async () => {
    renderApp('/budget')
    await screen.findByRole('heading', { level: 1 })
    const side = within(document.querySelector<HTMLElement>('.side-nav')!)
    const nav = side.getByRole('navigation', { name: 'Navigazione principale' })
    const links = within(nav).getAllByRole('link').map((l) => l.textContent)
    expect(links).toEqual(['Home', 'Movimenti', 'Budget', 'Analisi', 'Clienti', 'Tasse e contributi', 'Conti', 'Voci e categorie', 'Ricorrenze', 'Export'])
    expect(side.getByText('Attività')).toBeInTheDocument()
    expect(side.getByText('Gestione')).toBeInTheDocument()
    const mobile = within(document.querySelector<HTMLElement>('.mobile-nav')!).getAllByRole('link', { name: /^(?!Nuovo)/ }).map((l) => l.textContent)
    expect(mobile).toEqual(['Home', 'Movimenti', 'Budget', 'Analisi', 'Tasse'])
    expect(within(nav).getByRole('link', { name: 'Budget' })).toHaveAttribute('aria-current', 'page')
    expect(side.getByRole('link', { name: 'Nuovo movimento' })).toBeInTheDocument()
  })
})
