import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = () => void

function fakeWorker(state: string) {
  const handlers = new Map<string, Handler[]>()
  return {
    state,
    postMessage: vi.fn(),
    addEventListener: (type: string, h: Handler) => handlers.set(type, [...(handlers.get(type) ?? []), h]),
    fire(type: string) {
      handlers.get(type)?.forEach((h) => h())
    },
  }
}

function fakeSetup(opts: { controller?: boolean; waiting?: ReturnType<typeof fakeWorker> | null }) {
  const regHandlers = new Map<string, Handler[]>()
  const reg = {
    waiting: opts.waiting ?? null,
    installing: null as ReturnType<typeof fakeWorker> | null,
    update: vi.fn(() => Promise.resolve()),
    addEventListener: (type: string, h: Handler) => regHandlers.set(type, [...(regHandlers.get(type) ?? []), h]),
  }
  const container = {
    controller: opts.controller === false ? null : {},
    register: vi.fn(() => Promise.resolve(reg)),
  }
  const docHandlers = new Map<string, Handler[]>()
  const doc = {
    visibilityState: 'hidden' as DocumentVisibilityState,
    addEventListener: (type: string, h: Handler) => docHandlers.set(type, [...(docHandlers.get(type) ?? []), h]),
  }
  return {
    reg,
    container: container as unknown as ServiceWorkerContainer,
    registerMock: container.register,
    doc: doc as unknown as Pick<Document, 'addEventListener' | 'visibilityState'>,
    updateFound(worker: ReturnType<typeof fakeWorker>) {
      reg.installing = worker
      regHandlers.get('updatefound')?.forEach((h) => h())
    },
    showDoc() {
      doc.visibilityState = 'visible'
      docHandlers.get('visibilitychange')?.forEach((h) => h())
    },
  }
}

async function load() {
  vi.resetModules()
  return await import('./register-sw.ts')
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('aggiornamento della app', () => {
  it('registra senza usare la cache HTTP e cerca subito una nuova versione', async () => {
    const { watchUpdates } = await load()
    const s = fakeSetup({})
    await watchUpdates(s.container, s.doc, () => 1000)
    expect(s.registerMock).toHaveBeenCalledWith('/sw.js', { updateViaCache: 'none' })
    expect(s.reg.update).toHaveBeenCalledTimes(1)
  })

  it('all\'apertura una versione già in attesa si attiva da sola, con la schermata di caricamento', async () => {
    const { watchUpdates, onUpdating, onUpdateAvailable } = await load()
    const waiting = fakeWorker('installed')
    const s = fakeSetup({ waiting })
    const updating = vi.fn()
    const banner = vi.fn()
    onUpdating(updating)
    onUpdateAvailable(banner)
    await watchUpdates(s.container, s.doc, () => 1000)
    expect(updating).toHaveBeenLastCalledWith(true)
    expect(waiting.postMessage).not.toHaveBeenCalled()
    vi.advanceTimersByTime(800)
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(banner).toHaveBeenLastCalledWith(null)
  })

  it('una versione scaricata nei primi secondi si attiva da sola', async () => {
    const { watchUpdates } = await load()
    const s = fakeSetup({})
    await watchUpdates(s.container, s.doc, () => 3000)
    const worker = fakeWorker('installing')
    s.updateFound(worker)
    worker.state = 'installed'
    worker.fire('statechange')
    vi.advanceTimersByTime(800)
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })

  it('nei primi secondi la schermata di caricamento compare già mentre la versione si scarica, e sparisce se il download fallisce', async () => {
    const { watchUpdates, onUpdating } = await load()
    const s = fakeSetup({})
    const updating = vi.fn()
    onUpdating(updating)
    await watchUpdates(s.container, s.doc, () => 3000)
    const worker = fakeWorker('installing')
    s.updateFound(worker)
    expect(updating).toHaveBeenLastCalledWith(true)
    expect(worker.postMessage).not.toHaveBeenCalled()
    worker.state = 'redundant'
    worker.fire('statechange')
    expect(updating).toHaveBeenLastCalledWith(false)
  })

  it('a app già in uso la schermata di caricamento non compare durante il download', async () => {
    const { watchUpdates, onUpdating } = await load()
    const s = fakeSetup({})
    const updating = vi.fn()
    onUpdating(updating)
    await watchUpdates(s.container, s.doc, () => 60_000)
    s.updateFound(fakeWorker('installing'))
    expect(updating).not.toHaveBeenCalledWith(true)
  })

  it('una versione trovata a app già in uso non ricarica: compare il banner', async () => {
    const { watchUpdates, onUpdateAvailable } = await load()
    const s = fakeSetup({})
    const banner = vi.fn()
    onUpdateAvailable(banner)
    await watchUpdates(s.container, s.doc, () => 60_000)
    const worker = fakeWorker('installing')
    s.updateFound(worker)
    worker.state = 'installed'
    worker.fire('statechange')
    expect(worker.postMessage).not.toHaveBeenCalled()
    expect(banner).toHaveBeenLastCalledWith(worker)
  })

  it('"Aggiorna" attiva la versione in attesa e mostra la schermata di caricamento', async () => {
    const { watchUpdates, onUpdateAvailable, applyUpdate, onUpdating } = await load()
    const s = fakeSetup({})
    onUpdateAvailable(() => {})
    const updating = vi.fn()
    onUpdating(updating)
    await watchUpdates(s.container, s.doc, () => 60_000)
    const worker = fakeWorker('installed')
    s.updateFound(worker)
    worker.fire('statechange')
    applyUpdate()
    expect(updating).toHaveBeenLastCalledWith(true)
    vi.advanceTimersByTime(800)
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })

  it('la schermata di caricamento sparisce da sola se la nuova versione non parte', async () => {
    const { watchUpdates, onUpdating } = await load()
    const waiting = fakeWorker('installed')
    const s = fakeSetup({ waiting })
    const updating = vi.fn()
    onUpdating(updating)
    await watchUpdates(s.container, s.doc, () => 1000)
    expect(updating).toHaveBeenLastCalledWith(true)
    vi.advanceTimersByTime(10_001)
    expect(updating).toHaveBeenLastCalledWith(false)
  })

  it('la schermata di caricamento resta almeno 800 ms anche se la versione si scarica prima', async () => {
    const { watchUpdates } = await load()
    const s = fakeSetup({})
    await watchUpdates(s.container, s.doc, () => 3000)
    const worker = fakeWorker('installing')
    s.updateFound(worker)
    vi.advanceTimersByTime(700)
    worker.state = 'installed'
    worker.fire('statechange')
    vi.advanceTimersByTime(99)
    expect(worker.postMessage).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })

  it('alla prima installazione (senza controller) non scatta nessun aggiornamento', async () => {
    const { watchUpdates } = await load()
    const waiting = fakeWorker('installed')
    const s = fakeSetup({ controller: false, waiting })
    await watchUpdates(s.container, s.doc, () => 1000)
    expect(waiting.postMessage).not.toHaveBeenCalled()
  })

  it('cerca una nuova versione quando l\'app torna in primo piano, con il timer e con "tira per aggiornare"', async () => {
    const { watchUpdates, checkForUpdate } = await load()
    const s = fakeSetup({})
    await watchUpdates(s.container, s.doc, () => 1000)
    expect(s.reg.update).toHaveBeenCalledTimes(1)
    s.showDoc()
    expect(s.reg.update).toHaveBeenCalledTimes(2)
    checkForUpdate()
    expect(s.reg.update).toHaveBeenCalledTimes(3)
    vi.advanceTimersByTime(60 * 60 * 1000)
    expect(s.reg.update).toHaveBeenCalledTimes(4)
  })
})
