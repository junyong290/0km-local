const local = import.meta.env.DEV && ['localhost', '127.0.0.1'].includes(location.hostname)
export const flightImage = local ? '/media/departure.jpg' : '/media/archipelago-75.webp'
export const mailImage = '/art/atlas/mail-1512.webp'
export const mailSet = [960, 1512, 2172].map(w => `/art/atlas/mail-${w}.webp ${w}w`).join(', ')
export const mailSizes = '(max-width: 680px) max(680px, 100vw), (max-width: 1500px) 94vw, 1400px'

// Start alongside the lazy route chunk. The image and preload must select
// the same candidate. Never compete with the landing film or a boarding link.
export function preloadCover(path: string) {
  const mail = path === '/mate'
  if (!mail && path !== '/flight') return
  if (document.querySelector(`link[data-cover="${path}"]`)) return
  const tag = document.createElement('link')
  tag.rel = 'preload'
  tag.as = 'image'
  tag.fetchPriority = 'high'
  tag.dataset.cover = path
  if (mail) {
    tag.imageSrcset = mailSet
    tag.imageSizes = mailSizes
  }
  tag.href = mail ? mailImage : flightImage
  document.head.append(tag)
}
