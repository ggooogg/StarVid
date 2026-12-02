// 代理选项的 value 需与 douban.js / imageProxy.js 的分支保持一致
export const CORS_PROXY_ZWEI = 'https://ciao-cors.is-an.org/'
export const CORS_PROXY_ZSC = 'https://p.zsc5566.dpdns.org/'

const THANKS_CMLIUSSSS = { text: 'Thanks to @CMLiussss', url: 'https://github.com/cmliu' }
const THANKS_ZWEI = { text: 'Thanks to @Zwei', url: 'https://github.com/bestzwei' }

export const DEFAULT_DOUBAN_DATA_PROXY = 'cmliussss-cdn-tencent'
export const DEFAULT_DOUBAN_IMAGE_PROXY = 'cmliussss-cdn-tencent'

export const DOUBAN_DATA_PROXIES = [
  {
    value: 'cmliussss-cdn-tencent',
    label: '腾讯云 CDN（CMLiussss，推荐）',
    desc: '数据走 CMLiussss 腾讯云镜像 m.douban.cmliussss.net，免跨域直连',
    thanks: THANKS_CMLIUSSSS,
  },
  {
    value: 'cmliussss-cdn-ali',
    label: '阿里云 CDN（CMLiussss）',
    desc: '数据走 CMLiussss 阿里云镜像 m.douban.cmliussss.com，免跨域直连',
    thanks: THANKS_CMLIUSSSS,
  },
  {
    value: 'cors-proxy-zwei',
    label: 'CORS 代理 By Zwei',
    desc: '数据经 ciao-cors.is-an.org 转发',
    thanks: THANKS_ZWEI,
  },
  {
    value: 'cors-proxy-zsc',
    label: 'CORS 代理镜像（zsc5566）',
    desc: 'cors-proxy-zwei 的镜像站点，功能一致',
    thanks: THANKS_ZWEI,
  },
  {
    value: 'custom',
    label: '自定义代理',
    desc: '数据走你填写的代理前缀（前缀 + encodeURIComponent(目标地址)）',
  },
]

export const DOUBAN_IMAGE_PROXIES = [
  {
    value: 'cmliussss-cdn-tencent',
    label: '腾讯云 CDN（CMLiussss，推荐）',
    desc: '图片走 CMLiussss 腾讯云镜像，免跨域、各环境通用',
    thanks: THANKS_CMLIUSSSS,
  },
  {
    value: 'cmliussss-cdn-ali',
    label: '阿里云 CDN（CMLiussss）',
    desc: '图片走 CMLiussss 阿里云镜像',
    thanks: THANKS_CMLIUSSSS,
  },
  {
    value: 'site-edge',
    label: '本站云函数（自动补 Referer）',
    desc: '图片经项目 /e/ 云函数转发，服务端补豆瓣 Referer，规避 418 / 403',
  },
  {
    value: 'custom',
    label: '自定义代理',
    desc: '图片走你填写的代理前缀（前缀 + encodeURIComponent(图片地址)）',
  },
]