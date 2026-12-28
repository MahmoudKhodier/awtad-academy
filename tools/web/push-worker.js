// Composed into awtad-sw.js. Only the language can come from a remote message.
{
  self.addEventListener('push', event => {
    let english = false
    try { english = event.data?.json()?.lang === 'en' } catch { /* use the default language */ }
    event.waitUntil(self.registration.showNotification(english ? 'Awtad' : 'أوتاد', {
      body: english ? 'Open the app to see what’s new.' : 'افتح التطبيق للاطّلاع على الجديد.',
      lang: english ? 'en' : 'ar',
      dir: english ? 'ltr' : 'rtl',
      tag: 'awtad-update',
    }))
  })

  self.addEventListener('notificationclick', event => {
    if (event.notification.tag !== 'awtad-update') return
    event.notification.close()
    event.waitUntil((async () => {
      const scope = self.registration.scope
      const windows = await self.clients.matchAll({ type: 'window' })
      const app = windows.find(client => {
        const url = new URL(client.url)
        return !url.search && [scope, scope + 'index.html'].includes(url.origin + url.pathname)
      })
      if (app) return app.focus()
      return self.clients.openWindow(scope)
    })())
  })
}
