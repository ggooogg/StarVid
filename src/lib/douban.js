import {
  CORS_PROXY_ZWEI,
  CORS_PROXY_ZSC,
  DEFAULT_DOUBAN_DATA_PROXY,
} from './doubanProxies'

const DOUBAN_HOST = 'https://m.douban.com'
const DOUBAN_CDN_TENCENT = 'https://m.douban.cmliussss.net'
const DOUBAN_CDN_ALI = 'https://m.douban.cmliussss.com'

const DOUBAN_TIMEOUT = Number(import.meta.env.VITE_DOUBAN_TIMEOUT) || 10000

function getProxyConfig() {
  return {
    proxyType: localStorage.getItem('doubanProxyType') || DEFAULT_DOUBAN_DATA_PROXY,
    proxyUrl: localStorage.getItem('doubanProxyUrl') || '',
  }
}

// CDN 镜像为域名替换直连；zwei / zsc 为「前缀 + 原始 URL」直拼
function buildDataProxyUrl(targetUrl) {
  const { proxyType, proxyUrl } = getProxyConfig()
  switch (proxyType) {
    case 'cmliussss-cdn-ali':
      return targetUrl.replace(DOUBAN_HOST, DOUBAN_CDN_ALI)
    case 'cors-proxy-zwei':
      return `${CORS_PROXY_ZWEI}${targetUrl}`
    case 'cors-proxy-zsc':
      return `${CORS_PROXY_ZSC}${targetUrl}`
    case 'custom':
      if (proxyUrl) return `${proxyUrl}${encodeURIComponent(targetUrl)}`
    // 未填写前缀时回退默认腾讯云 CDN
    // eslint-disable-next-line no-fallthrough
    case 'cmliussss-cdn-tencent':
    default:
      return targetUrl.replace(DOUBAN_HOST, DOUBAN_CDN_TENCENT)
  }
}

async function fetchWithTimeout(targetUrl, headers = {}) {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), DOUBAN_TIMEOUT)

  try {
    const response = await fetch(buildDataProxyUrl(targetUrl), {
      signal: controller.signal,
      headers,
    })
    return response
  } finally {
    clearTimeout(timeoutId)
  }
}

export async function getDoubanCategories(params) {
  const { kind, category, type, pageLimit = 25, pageStart = 0 } = params
  const target = `${DOUBAN_HOST}/rexxar/api/v2/subject/recent_hot/${kind}?start=${pageStart}&limit=${pageLimit}&category=${category}&type=${type}`

  const response = await fetchWithTimeout(target)
  if (!response.ok) throw new Error(`HTTP error! Status: ${response.status}`)

  const data = await response.json()
  return {
    code: 200,
    message: '获取成功',
    list: (data.items || []).map((item) => ({
      id: item.id,
      title: item.title,
      poster: item.pic?.normal || item.pic?.large || '',
      rate: item.rating?.value ? item.rating.value.toFixed(1) : '',
      year: item.card_subtitle?.match(/(\d{4})/)?.[1] || '',
      type: item.type === 'tv' ? 'tv' : 'movie',
    })),
  }
}

export async function getDoubanRecommends(params) {
  const { kind, pageLimit = 25, pageStart = 0 } = params
  let { category, format, region, year, platform, sort, label } = params
  // 「全部」在接口里等价于不传该维度
  if (category === 'all') category = ''
  if (format === 'all') format = ''
  if (label === 'all') label = ''
  if (region === 'all') region = ''
  if (year === 'all') year = ''
  if (platform === 'all') platform = ''
  if (sort === 'T') sort = ''

  const selectedCategories = { 类型: category }
  if (format) selectedCategories['形式'] = format
  if (region) selectedCategories['地区'] = region

  const tags = []
  if (category) tags.push(category)
  if (!category && format) tags.push(format)
  if (label) tags.push(label)
  if (region) tags.push(region)
  if (year) tags.push(year)
  if (platform) tags.push(platform)

  const reqParams = new URLSearchParams()
  reqParams.append('refresh', '0')
  reqParams.append('start', String(pageStart))
  reqParams.append('count', String(pageLimit))
  reqParams.append('selected_categories', JSON.stringify(selectedCategories))
  reqParams.append('uncollect', 'false')
  reqParams.append('score_range', '0,10')
  reqParams.append('tags', tags.join(','))
  if (sort) reqParams.append('sort', sort)

  const target = `${DOUBAN_HOST}/rexxar/api/v2/${kind}/recommend?${reqParams.toString()}`

  const response = await fetchWithTimeout(target)
  if (!response.ok) throw new Error(`HTTP error! Status: ${response.status}`)

  const data = await response.json()
  return {
    code: 200,
    message: '获取成功',
    // 仅保留电影/剧集
    list: (data.items || [])
      .filter((item) => item.type === 'movie' || item.type === 'tv')
      .map((item) => ({
        id: item.id,
        title: item.title,
        poster: item.pic?.normal || item.pic?.large || '',
        rate: item.rating?.value ? item.rating.value.toFixed(1) : '',
        year: item.year,
        type: item.type === 'tv' ? 'tv' : 'movie',
      })),
  }
}
