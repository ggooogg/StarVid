// 资源站（CMS 采集接口）配置与代理地址构造

import { reactive } from 'vue'

// dev 走本地 /proxy/ 中间件，build 走云函数 /e/（可用 VITE_PROXY_MODE 覆盖）
const PROXY_MODE =
  import.meta.env.VITE_PROXY_MODE || (import.meta.env.DEV ? 'proxy' : 'function')

const DEV_PROXY_URL = import.meta.env.VITE_PROXY_URL || '/proxy/'

const FUNC_URL = import.meta.env.VITE_FUNC_URL || '/e/'

// 配置后资源站请求默认走腾讯云 CDN，为空则回退云函数 / 本地代理
const CDN_PROXY_URL = (import.meta.env.VITE_CDN_PROXY_URL || '').trim()

// 统一出口：腾讯云 CDN > 云函数 /e/（生产）> 本地 /proxy/（开发）
export function buildProxyUrl(apiUrl) {
  if (CDN_PROXY_URL) {
    const prefix = CDN_PROXY_URL.endsWith('/') ? CDN_PROXY_URL : CDN_PROXY_URL + '/'
    return prefix + encodeURIComponent(apiUrl)
  }
  if (PROXY_MODE === 'function') {
    // 协议占位符编码，规避平台对明文协议头的拦截
    const transformed = String(apiUrl)
      .replace(/^https:\/\//i, 'ht-tps://')
      .replace(/^http:\/\//i, 'ht-tp://')
    return FUNC_URL + encodeURIComponent(transformed)
  }
  const prefix = DEV_PROXY_URL.endsWith('/') ? DEV_PROXY_URL : DEV_PROXY_URL + '/'
  return prefix + encodeURIComponent(apiUrl)
}

const PROXY_UA =
  import.meta.env.VITE_PROXY_UA ||
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36'

// 资源站列表唯一来源：tv-and-iptv 的 tvbox.json，启动时拉取，更新无需重新发版
// cnb.cool 的 CORS 固定为 docs.cnb.cool，浏览器端必须经上面的代理转发
const REMOTE_SITES_URL = 'https://cnb.cool/opend4/tv-and-iptv/-/git/raw/main/tvbox.json'
const SITES_TIMEOUT = 8000

// tvbox.json 只取 CMS 采集站（type 1）
function normalizeSites(data) {
  const sites = data && Array.isArray(data.sites) ? data.sites : []
  const list = []
  const seen = new Set()
  for (const site of sites) {
    if (!site || (site.type !== 1 && site.type !== '1')) continue
    const key = String(site.key || '').trim()
    const api = String(site.api || '').trim()
    if (!key || !api || seen.has(key) || !/^https?:\/\//i.test(api)) continue
    seen.add(key)
    list.push({ key, api, name: String(site.name || '').trim() || key })
  }
  return list
}

// 采集站普遍混入伦理/三级/写真等色情分类，统一由 lib/contentFilter.js 在结果层拦截
export const API_SITES = reactive({})
export const ALL_SOURCE_KEYS = []
export const API_SITE_OPTIONS = reactive([])

// 接口配置：search（搜索/分页）、detail（按 ID 详情）
export const API_CONFIG = {
  search: {
    path: '?ac=videolist&wd=',
    pagePath: '?ac=videolist&wd={query}&pg={page}',
    maxPages: 3,
    headers: {
      'User-Agent': PROXY_UA,
      Accept: 'application/json',
    },
  },
  detail: {
    path: '?ac=videolist&ids=',
    headers: {
      'User-Agent': PROXY_UA,
      Accept: 'application/json',
    },
  },
}

const SELECTED_APIS_KEY = 'starvid_selected_apis'

function readStoredSelection() {
  try {
    const stored = JSON.parse(localStorage.getItem(SELECTED_APIS_KEY) || 'null')
    return Array.isArray(stored) && stored.length ? stored.map(String) : null
  } catch (e) {
    return null
  }
}

function applySites(list) {
  if (!list.length) return false
  for (const key of Object.keys(API_SITES)) delete API_SITES[key]
  list.forEach((site) => {
    API_SITES[site.key] = { api: site.api, name: site.name }
  })
  ALL_SOURCE_KEYS.splice(0, ALL_SOURCE_KEYS.length, ...list.map((site) => site.key))
  API_SITE_OPTIONS.splice(
    0,
    API_SITE_OPTIONS.length,
    ...list.map((site) => ({ key: site.key, name: site.name }))
  )
  return true
}

// 无保存的选源或全部失效时回退全部（默认全选）
export function getSelectedSources() {
  const stored = readStoredSelection()
  if (stored) {
    const validKeys = stored.filter((key) =>
      Object.prototype.hasOwnProperty.call(API_SITES, key)
    )
    if (validKeys.length) return validKeys
  }
  return [...ALL_SOURCE_KEYS]
}

export function setSelectedSources(keys) {
  localStorage.setItem(SELECTED_APIS_KEY, JSON.stringify(keys.map(String)))
}

let sitesPromise = null

// 多次调用只拉取一次；失败后允许下次重试
export function loadRemoteSites() {
  if (!sitesPromise) {
    sitesPromise = fetchRemoteSites().then((ok) => {
      if (!ok) sitesPromise = null
      return ok
    })
  }
  return sitesPromise
}

async function fetchRemoteSites() {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), SITES_TIMEOUT)
  try {
    const response = await fetch(buildProxyUrl(REMOTE_SITES_URL), {
      signal: controller.signal,
    })
    if (!response.ok) return false
    return applySites(normalizeSites(await response.json()))
  } catch (e) {
    return false
  } finally {
    clearTimeout(timer)
  }
}
