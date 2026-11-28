import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ listener: null as ((u: boolean) => void) | null }))
vi.mock('../lib/register-sw.ts', () => ({
  onUpdating: (l: (u: boolean) => void) => {
    state.listener = l
    l(false)
    return () => {}
  },
}))

import UpdateOverlay from './UpdateOverlay.tsx'

describe('UpdateOverlay', () => {
  it('compare solo durante l\'aggiornamento, con il messaggio', () => {
    render(<UpdateOverlay />)
    expect(screen.queryByText('Aggiornamento in corso')).toBeNull()
    act(() => state.listener?.(true))
    expect(screen.getByRole('status')).toHaveTextContent('Aggiornamento in corso')
    expect(screen.getByRole('status')).toHaveTextContent('ricarico l\'app')
    act(() => state.listener?.(false))
    expect(screen.queryByText('Aggiornamento in corso')).toBeNull()
  })
})
