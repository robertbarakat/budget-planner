import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ProvisionalBadge from './ProvisionalBadge.tsx'

describe('ProvisionalBadge', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('resta fino al 31 dicembre compreso', () => {
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59))
    render(<ProvisionalBadge year={2026} />)
    expect(screen.getByText('provvisorio')).toBeDefined()
  })

  it('sparisce dal 1° gennaio dell’anno dopo', () => {
    vi.setSystemTime(new Date(2027, 0, 1))
    render(<ProvisionalBadge year={2026} />)
    expect(screen.queryByText('provvisorio')).toBeNull()
  })

  it('c’è anche per un anno che deve ancora iniziare', () => {
    vi.setSystemTime(new Date(2026, 11, 25))
    render(<ProvisionalBadge year={2027} />)
    expect(screen.getByText('provvisorio')).toBeDefined()
  })
})
