function normalizeSearchText(text) {
  return String(text || '').toLowerCase().replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '')
}

function relevanceScore(title, query) {
  const target = normalizeSearchText(query)
  const normalizedTitle = normalizeSearchText(title)
  if (!target || !normalizedTitle) return 0
  if (normalizedTitle === target) return 10000
  if (normalizedTitle.startsWith(target)) return 8000
  if (normalizedTitle.includes(target)) return 7000
  return 0
}

export function sortSearchResults(results, query) {
  return results
    .map((item, index) => ({ item, index, score: relevanceScore(item.title, query) }))
    .filter((entry) => entry.score >= 7000)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item)
}
