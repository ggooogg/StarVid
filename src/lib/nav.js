export function playUrl({ source = '', id = '', title = '', stype = '' } = {}) {
  const params = new URLSearchParams()
  if (source) params.set('source', source)
  if (id) params.set('id', id)
  if (title) params.set('title', title)
  if (stype) params.set('stype', stype)
  return `/play?${params.toString()}`
}

export function searchUrl(query) {
  return `/search?q=${encodeURIComponent(query)}`
}