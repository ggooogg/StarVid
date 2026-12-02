// catch-all 代理：/e/<encodeURIComponent(url)> -> 还原协议占位符并代理上游

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36"

function restoreProtocol(rawUrl) {
  return rawUrl.replace('ht-tps://', 'https://').replace('ht-tp://', 'http://');
}

// 生成 e 云函数的绝对代理地址（用于 m3u8 内嵌套播放列表 / 密钥二次转发）
function makeM3u8Proxy(origin) {
  return (absoluteUrl) => {
    const transformed = String(absoluteUrl)
      .replace(/^https:\/\//i, 'ht-tps://')
      .replace(/^http:\/\//i, 'ht-tp://')
    return `${origin}/e/${encodeURIComponent(transformed)}`;
  };
}

// 改写 m3u8：嵌套播放列表 / #EXT-X-KEY 继续走云函数，ts/fMP4 分片改写为原始地址直连
// （避免云函数承载全部视频流量而触发安全预警）。
export function rewriteM3u8(content, baseUrl, proxy) {
  const resolve = (uri) => {
    try {
      return new URL(uri, baseUrl).href;
    } catch {
      return uri;
    }
  };
  const needProxy = (line, absoluteUrl) =>
    line.startsWith('#EXT-X-KEY') || /\.m3u8($|\?)/i.test(absoluteUrl);
  return content
    .split('\n')
    .map((line) => {
      if (!line.includes('URI=')) {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith('#')) {
          const abs = resolve(trimmed);
          return needProxy(line, abs) ? proxy(abs) : abs;
        }
        return line;
      }
      return line.replace(/URI="([^"]*)"/g, (_m, uri) => {
        const abs = resolve(uri);
        return `URI="${needProxy(line, abs) ? proxy(abs) : abs}"`;
      });
    })
    .join('\n');
}

// 豆瓣图片防盗链：只有豆瓣自家 Referer 才放行，代理层统一补上
const DOUBAN_IMAGE_HOST_RE = /(^|\.)doubanio\.com$/i;
const DOUBAN_IMAGE_REFERER = 'https://movie.douban.com/';
const DOUBAN_IMAGE_ACCEPT = 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8';

function isDoubanImageUrl(urlObj) {
  return DOUBAN_IMAGE_HOST_RE.test(urlObj.hostname);
}

async function tryFetch(url, referer) {
  const urlObj = new URL(url);
  const headers = {
    'User-Agent': UA,
    Accept: '*/*',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  };
  if (isDoubanImageUrl(urlObj)) {
    headers.Accept = DOUBAN_IMAGE_ACCEPT;
    headers.Referer = referer || DOUBAN_IMAGE_REFERER;
  } else {
    headers.Referer = referer || urlObj.origin;
  }
  return fetch(url, { headers, redirect: 'follow' });
}

// 返回首个成功响应；豆瓣图 418/403 时换用图片自身域名作 Referer 再试
async function fetchWithFallback(candidates) {
  let lastError;
  let lastResponse;
  for (const url of candidates) {
    try {
      const urlObj = new URL(url);
      let response = await tryFetch(url);
      if (isDoubanImageUrl(urlObj) && (response.status === 418 || response.status === 403)) {
        const retry = await tryFetch(url, urlObj.origin + '/').catch(() => null);
        if (retry) response = retry;
      }
      if (response.ok) return response;
      lastResponse = response;
    } catch (error) {
      lastError = error;
    }
  }
  if (lastResponse) return lastResponse;
  throw lastError;
}

function buildProxyHeaders(response) {
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Expose-Headers', '*');
  headers.delete('Content-Security-Policy');
  headers.delete('X-Frame-Options');
  headers.delete('X-Content-Type-Options');
  return headers;
}

function jsonError(message, status, extra = {}) {
  return new Response(JSON.stringify({ error: message, ...extra }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

function mergeIncomingQuery(targetUrl, incomingRequestUrl) {
  try {
    const base = new URL(targetUrl); // 此时协议已还原，可安全解析
    const extra = new URL(incomingRequestUrl).search;
    if (extra) base.search += (base.search ? '&' : '') + extra.slice(1);
    return base.href;
  } catch {
    return targetUrl; // 裸域名等无法解析时不合并，交由兜底逻辑处理
  }
}

async function proxyRequest(rawTargetUrl, incomingRequestUrl) {
  if (!rawTargetUrl) {
    return jsonError('缺少目标 URL', 400);
  }

  let targetUrl = restoreProtocol(rawTargetUrl);

  if (incomingRequestUrl) {
    targetUrl = mergeIncomingQuery(targetUrl, incomingRequestUrl);
  }

  // 无协议时 HTTPS / HTTP 兜底
  const candidates = /^https?:\/\//i.test(targetUrl)
    ? [targetUrl]
    : ['https://' + targetUrl, 'http://' + targetUrl];

  let response;
  try {
    response = await fetchWithFallback(candidates);
  } catch (error) {
    let message = error.message;
    if (error.message.includes("Failed to construct 'URL'")) {
      message = '无效的URL格式，请检查URL是否正确';
    } else if (error.message.includes('Failed to fetch')) {
      message = '请求失败，可能是URL不存在或网络问题';
    }
    return jsonError(message, 500, { originalUrl: rawTargetUrl });
  }

  // 文本类缓冲读取（需改写），二进制流式转发
  const contentType = response.headers.get('Content-Type') || '';
  const proxyHeaders = buildProxyHeaders(response);
  // 豆瓣图片走边缘缓存，避免每次刷首页都回源触发防盗链
  try {
    if (isDoubanImageUrl(new URL(targetUrl))) {
      proxyHeaders.set('Cache-Control', 'public, max-age=604800');
    }
  } catch {
    // 裸域名等无法解析时忽略缓存头
  }
  const isTextBased = /json|text|xml|html|javascript|css|svg/i.test(contentType);
  // m3u8 播放列表：需改写内部相对/绝对 URI（嵌套列表/密钥走代理，分片直连）
  const isM3u8 =
    /\.m3u8($|\?)/i.test(targetUrl) ||
    /mpegurl|vnd\.apple\.mpegurl/i.test(contentType);
  const origin = incomingRequestUrl
    ? new URL(incomingRequestUrl).origin
    : '';

  if (isTextBased || isM3u8) {
    const text = await response.text();
    // fetch 自动解压 gzip，但 Content-Length 仍是压缩后大小，必须删除
    for (const h of ['Content-Length', 'Content-Encoding', 'Transfer-Encoding']) {
      proxyHeaders.delete(h);
    }
    const finalText = isM3u8
      ? rewriteM3u8(text, targetUrl, makeM3u8Proxy(origin))
      : text;
    proxyHeaders.set(
      'Content-Type',
      isM3u8 ? 'application/vnd.apple.mpegurl' : contentType || 'text/plain; charset=utf-8'
    );
    return new Response(finalText, {
      status: response.status,
      statusText: response.statusText,
      headers: proxyHeaders,
    });
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: proxyHeaders,
  });
}

function parsePathTarget(paramsDefault) {
  const raw = Array.isArray(paramsDefault)
    ? paramsDefault.join('/')
    : String(paramsDefault ?? '');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function onRequest(context) {
  const target = parsePathTarget(context.params.default);
  return proxyRequest(target || '', context.request.url);
}
