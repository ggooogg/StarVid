import Hls from 'hls.js'

function getVideoResolutionFromM3u8(m3u8Url) {
  return new Promise((resolve, reject) => {
    try {
      const video = document.createElement('video')
      video.muted = true
      video.preload = 'metadata'

      const pingStart = performance.now()
      let pingTime = 0
      fetch(m3u8Url, { method: 'HEAD', mode: 'no-cors' })
        .then(() => {
          pingTime = performance.now() - pingStart
        })
        .catch(() => {
          pingTime = performance.now() - pingStart
        })

      const hls = new Hls()

      const timeout = setTimeout(() => {
        hls.destroy()
        video.remove()
        reject(new Error('Timeout loading video metadata'))
      }, 4000)

      video.onerror = () => {
        clearTimeout(timeout)
        hls.destroy()
        video.remove()
        reject(new Error('Failed to load video metadata'))
      }

      let actualLoadSpeed = '未知'
      let hasSpeedCalculated = false
      let hasMetadataLoaded = false
      let fragmentStartTime = 0

      const checkAndResolve = () => {
        if (hasMetadataLoaded && hasSpeedCalculated) {
          clearTimeout(timeout)
          const width = video.videoWidth
          hls.destroy()
          video.remove()

          if (width && width > 0) {
            const quality =
              width >= 3840
                ? '4K'
                : width >= 2560
                ? '2K'
                : width >= 1920
                ? '1080p'
                : width >= 1280
                ? '720p'
                : width >= 854
                ? '480p'
                : 'SD'
            resolve({
              quality,
              loadSpeed: actualLoadSpeed,
              pingTime: Math.round(pingTime),
            })
          } else {
            resolve({
              quality: '未知',
              loadSpeed: actualLoadSpeed,
              pingTime: Math.round(pingTime),
            })
          }
        }
      }

      hls.on(Hls.Events.FRAG_LOADING, () => {
        fragmentStartTime = performance.now()
      })

      hls.on(Hls.Events.FRAG_LOADED, (_event, data) => {
        if (fragmentStartTime > 0 && data && data.payload && !hasSpeedCalculated) {
          const loadTime = performance.now() - fragmentStartTime
          const size = data.payload.byteLength || 0
          if (loadTime > 0 && size > 0) {
            const speedKBps = size / 1024 / (loadTime / 1000)
            actualLoadSpeed =
              speedKBps >= 1024
                ? `${(speedKBps / 1024).toFixed(1)} MB/s`
                : `${speedKBps.toFixed(1)} KB/s`
            hasSpeedCalculated = true
            checkAndResolve()
          }
        }
      })

      hls.loadSource(m3u8Url)
      hls.attachMedia(video)

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data && data.fatal) {
          clearTimeout(timeout)
          hls.destroy()
          video.remove()
          reject(new Error(`HLS播放失败: ${data.type}`))
        }
      })

      video.onloadedmetadata = () => {
        hasMetadataLoaded = true
        checkAndResolve()
      }
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)))
    }
  })
}

export function sourceInfoKey(source) {
  return `${source.source}-${source.id}`
}

export function speedToKBps(text) {
  const m = /^([\d.]+)\s*(KB\/s|MB\/s)$/.exec(String(text))
  if (!m) return null
  return m[2] === 'MB/s' ? parseFloat(m[1]) * 1024 : parseFloat(m[1])
}

const clamp = (v) => Math.min(100, Math.max(0, v))

// 综合得分（满分 100）：画质 40% + 速度 40% + 延迟 20%
export function calculateSourceScore(testResult, maxSpeed, minPing, maxPing) {
  const qualityScore =
    { '4K': 100, '2K': 85, '1080p': 75, '720p': 60, '480p': 40, SD: 20 }[testResult.quality] || 0
  const kbps = speedToKBps(testResult.loadSpeed)
  const speedScore = kbps === null ? 30 : clamp((kbps / maxSpeed) * 100)
  let score = qualityScore * 0.4 + speedScore * 0.4
  const pingScore = (() => {
    const ping = testResult.pingTime
    if (ping <= 0) return 0
    if (maxPing === minPing) return 100
    return clamp(((maxPing - ping) / (maxPing - minPing)) * 100)
  })()
  score += pingScore * 0.2
  return Math.round(score * 100) / 100
}

export function normalizeScoreInputs(results) {
  const validSpeeds = results
    .map((r) => speedToKBps(r.testResult.loadSpeed) || 0)
    .filter((v) => v > 0)
  const maxSpeed = validSpeeds.length ? Math.max(...validSpeeds) : 1024

  const validPings = results.map((r) => r.testResult.pingTime).filter((p) => p > 0)
  const minPing = validPings.length ? Math.min(...validPings) : 50
  const maxPing = validPings.length ? Math.max(...validPings) : 1000

  return { maxSpeed, minPing, maxPing }
}

// 第 1 集常被站点放预告片，优先测第 2 集更能反映正片画质
function pickProbeUrl(source) {
  const urls = source.episodes_urls || []
  return urls.length > 1 ? urls[1] : urls[0] || ''
}

export async function probeSource(source) {
  const url = pickProbeUrl(source)
  if (!url) return null
  try {
    return await getVideoResolutionFromM3u8(url)
  } catch (e) {
    return { quality: '错误', loadSpeed: '未知', pingTime: 0, hasError: true }
  }
}
