// Same-origin bootstrap before Vue, including on invitation URLs.
(() => {
  let choice
  try { choice = localStorage.getItem('atlas.theme') } catch {}
  const dark = choice === 'dark' || (choice !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  const root = document.documentElement
  root.dataset.theme = root.style.colorScheme = dark ? 'dark' : 'light'
  root.style.backgroundColor = dark ? '#141419' : '#F3F0EA'
  document.querySelector('meta[name="theme-color"]').content = root.style.backgroundColor
})()
