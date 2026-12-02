import { API_SITES, buildProxyUrl, getSelectedSources, loadRemoteSites } from '../data/apiSites'
import { isAdultContent } from './contentFilter'

const API_TIMEOUT = Number(import.meta.env.VITE_API_TIMEOUT) || 15000
const CACHE_TTL = 10 * 60 * 1000

const SHORT_CHANNELS = {
  live: { name: '真人短剧', hint: '真人出演 · 每日上新', sourceKey: 'iqiyizy', typeId: 38 },
  aicomic: { name: 'AI 漫剧', hint: 'AI 绘制 · 连载漫剧', sourceKey: 'iqiyizy', typeId: 43 },
  comic: { name: '爽文短剧', hint: '爽文漫剧 · 每日更新', sourceKey: '360zy' },
}

const SHORT_CHANNEL_KEYS = ['live', 'aicomic', 'comic']

const feedCache = new Map()

function parseEpisodes(playUrl) {
  if (!playUrl || typeof playUrl !== 'string') return []
  const groups = playUrl.split('$$$').filter(Boolean)
  let best = []
  for (const group of groups) {
    const list = []
    for (const segment of group.split('#')) {
      const text = segment.trim()
      if (!text) continue
      const parts = text.split('$')
      const title = (parts.length > 1 ? parts[0] : '').trim()
      const url = (parts.length > 1 ? parts[1] : parts[0]).trim()
      if (!/^https?:\/\//i.test(url)) continue
      if (!/\.(m3u8|mp4)(\?|$)/i.test(url)) continue
      list.push({ index: list.length + 1, title: title || `第${list.length + 1}集`, url })
    }
    if (list.length > best.length) best = list
  }
  return best
}

function cleanText(text) {
  return String(text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseTime(text) {
  const value = String(text || '').trim()
  if (!value) return 0
  const time = new Date(value.replace(/-/g, '/')).getTime()
  return Number.isNaN(time) ? 0 : time
}

function titleKey(title) {
  return String(title || '').replace(/[\s·:：\-—_/\\()（）[\]【】]/g, '').toLowerCase()
}

function normalizeItem(raw, sourceKey, channel) {
  const site = API_SITES[sourceKey]
  const episodes = parseEpisodes(raw.vod_play_url)
  if (!episodes.length) return null
  const title = cleanText(raw.vod_name)
  if (!title) return null
  if (isAdultContent({ type_name: raw.type_name, class: raw.vod_class, title })) return null
  const score = Number.parseFloat(raw.vod_douban_score || raw.vod_score) || 0
  return {
    key: `${sourceKey}_${raw.vod_id}`,
    id: String(raw.vod_id),
    source: sourceKey,
    source_name: site?.name || sourceKey,
    title,
    poster: raw.vod_pic || raw.vod_pic_slide || '',
    year: String(raw.vod_year || ''),
    channel,
    type_name: String(raw.type_name || '').trim(),
    remarks: String(raw.vod_remarks || '').trim(),
    heat: Number(raw.vod_hits) || 0,
    score,
    rate: score ? score.toFixed(1) : '',
    updated_at: parseTime(raw.vod_time),
    episodes: episodes.length,
  }
}

async function fetchJson(url) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT)
  try {
    const response = await fetch(buildProxyUrl(url), { signal: controller.signal })
    if (!response.ok) return null
    const data = await response.json()
    return data && Array.isArray(data.list) ? data : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// 单频道取数：爱奇艺按分类 ID，360 按页面过滤「短剧 / 漫剧」
async function fetchChannel(channel) {
  const conf = SHORT_CHANNELS[channel]
  if (!conf) return []
  const site = API_SITES[conf.sourceKey]
  if (!site) return []

  const pages = channel === 'comic' ? 2 : 1
  const lists = await Promise.all(
    Array.from({ length: pages }, (_, index) => {
      let url = `${site.api}?ac=videolist&pg=${index + 1}`
      if (conf.typeId) url += `&t=${conf.typeId}`
      return fetchJson(url)
    })
  )

  const items = []
  for (const data of lists) {
    if (!data) continue
    for (const raw of data.list) {
      const item = normalizeItem(raw, conf.sourceKey, channel)
      if (!item) continue
      if (channel === 'comic' && !/短剧|漫剧/.test(`${item.type_name} ${item.title}`)) continue
      items.push(item)
    }
  }
  return items
}

// 同名同年合并，保留集数最多 / 热度最高的那条
function dedupe(items) {
  const map = new Map()
  for (const item of items) {
    const key = `${titleKey(item.title)}|${item.year || ''}`
    const exists = map.get(key)
    if (!exists) {
      map.set(key, item)
      continue
    }
    if (item.episodes > exists.episodes || (item.episodes === exists.episodes && item.heat > exists.heat)) {
      map.set(key, item)
    }
  }
  return [...map.values()]
}

function byHeat(a, b) {
  return b.heat - a.heat || b.updated_at - a.updated_at
}

function byNewest(a, b) {
  return b.updated_at - a.updated_at || b.heat - a.heat
}

// tab: all | live | aicomic | comic
export async function loadShortShelves(tab = 'all') {
  await loadRemoteSites()
  const selected = new Set(getSelectedSources())
  const channels = (tab === 'all' ? SHORT_CHANNEL_KEYS : [tab]).filter((key) => {
    const conf = SHORT_CHANNELS[key]
    return conf && selected.has(conf.sourceKey)
  })
  if (!channels.length) return []

  const cacheKey = `${[...selected].sort().join(',')}|${tab}`
  const cached = feedCache.get(cacheKey)
  if (cached && Date.now() - cached.at < CACHE_TTL) return cached.shelves

  const lists = await Promise.all(channels.map((channel) => fetchChannel(channel).catch(() => [])))
  const shelves = channels.map((channel, index) => {
    const conf = SHORT_CHANNELS[channel]
    const items = dedupe(lists[index])
    if (tab !== 'all') {
      return [
        {
          key: `${channel}-hot`,
          title: `${conf.name} · 热播`,
          note: '按采集站热度排序',
          items: [...items].sort(byHeat).slice(0, 12),
        },
        {
          key: `${channel}-new`,
          title: `${conf.name} · 刚刚上新`,
          note: conf.hint,
          items: [...items].sort(byNewest).slice(0, 12),
        },
      ]
    }
    return [
      {
        key: channel,
        title: conf.name,
        note: conf.hint,
        items: [...items].sort(byHeat).slice(0, 12),
      },
    ]
  })

  const flat = shelves.flat().filter((shelf) => shelf.items.length)
  feedCache.set(cacheKey, { at: Date.now(), shelves: flat })
  return flat
}