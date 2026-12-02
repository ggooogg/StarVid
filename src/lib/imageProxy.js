// 豆瓣图床无 Referer 或站外 Referer 都会被拒（418 / 403）
// 只有 imgN.doubanio.com 有现成镜像，其余域名交给云函数补 Referer
import { DEFAULT_DOUBAN_IMAGE_PROXY } from './doubanProxies'
import { buildProxyUrl } from '../data/apiSites'

function getImageProxyConfig() {
  return {
    proxyType:
      localStorage.getItem('doubanImageProxyType') || DEFAULT_DOUBAN_IMAGE_PROXY,
    proxyUrl: localStorage.getItem('doubanImageProxyUrl') || '',
  }
}

const MIRRORABLE_DOUBAN = /img\d+\.doubanio\.com/

function isDoubanImage(url) {
  return String(url).includes('.doubanio.com')
}

function mirrorOrProxy(url, mirrorHost) {
  if (!MIRRORABLE_DOUBAN.test(url)) return buildProxyUrl(url)
  return url.replace(/img\d+\.doubanio\.com/g, mirrorHost)
}

export function processImageUrl(originalUrl) {
  if (!originalUrl) return originalUrl
  const url = String(originalUrl)
  if (!isDoubanImage(url)) {
    if (window.location.protocol === 'https:' && /^http:\/\//i.test(url)) {
      return buildProxyUrl(url)
    }
    return url
  }

  const { proxyType, proxyUrl } = getImageProxyConfig()
  switch (proxyType) {
    case 'cmliussss-cdn-ali':
      return mirrorOrProxy(url, 'img.doubanio.cmliussss.com')
    case 'site-edge':
      return buildProxyUrl(url)
    case 'custom':
      if (proxyUrl) return `${proxyUrl}${encodeURIComponent(url)}`
    // 未填写前缀时回退默认腾讯云 CDN
    // eslint-disable-next-line no-fallthrough
    case 'cmliussss-cdn-tencent':
    default:
      return mirrorOrProxy(url, 'img.doubanio.cmliussss.net')
  }
}

// 降级链：当前代理 → 站点云函数（自动补豆瓣 Referer）
export function imageCandidates(originalUrl) {
  if (!originalUrl) return []
  const url = String(originalUrl)
  const primary = processImageUrl(url)
  const list = primary ? [primary] : []
  if (isDoubanImage(url)) {
    const proxied = buildProxyUrl(url)
    if (!list.includes(proxied)) list.push(proxied)
  } else if (!list.includes(url)) {
    if (window.location.protocol !== 'https:' || !/^http:\/\//i.test(url)) list.push(url)
  }
  return list
}