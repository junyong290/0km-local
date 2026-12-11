self.addEventListener('push', event => {
  event.waitUntil((async () => {
    const response = await fetch('/api/v1/study-alarms', {credentials:'same-origin',cache:'no-store'})
    if (!response.ok) return
    const {alarms} = await response.json()
    for (const alarm of alarms) {
      await self.registration.showNotification('0km · 출발이 가까워졌어요', {
        body: '스터디 비행 대기실에서 탑승을 준비하세요.',
        tag: alarm.id + '-' + alarm.revision,
        data: {id:alarm.id}
      })
    }
  })())
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow('/#/study-flights/' + encodeURIComponent(event.notification.data.id)))
})
