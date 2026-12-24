// Service worker della sola shell. Mai in cache: Supabase e qualsiasi altra origine, /api/.
const CACHE = 'shell-__BUILD_ID__'
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/favicon.svg']
// JS e CSS della build (li elenca vite.config.ts): scaricati subito, così ogni pagina si apre anche offline o dopo un deploy.
const ASSETS = [] /* __ASSETS__ */

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([...SHELL, ...ASSETS])))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put('/', copy))
          return res
        })
        .catch(() => caches.match('/')),
    )
    return
  }

  if (url.pathname.startsWith('/assets/') || SHELL.includes(url.pathname)) {
    // Mai in cache una pagina HTML al posto di un file: durante un deploy un file nuovo può rispondere con l'HTML della pagina.
    const isHtml = (res) => (res.headers.get('content-type') || '').includes('text/html')
    event.respondWith(
      // ignoreVary: i file scaricati all'installazione hanno intestazioni diverse da quelle della pagina che li chiede.
      caches.match(req, { ignoreVary: true }).then((hit) => {
        if (hit && !isHtml(hit)) return hit
        return fetch(req).then((res) => {
          if (res.ok && !isHtml(res)) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(req, copy))
          }
          return res
        })
      }),
    )
  }
})
