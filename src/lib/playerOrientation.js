/**
 * 播放器全屏 / 横屏方向控制（纯逻辑，不依赖 Vue 与 ArtPlayer）。
 *
 * 规则：页面内不跟随设备旋转；点全屏直接进横屏全屏；全屏中翻到另一侧要无缝跟过去；
 * 全屏中稳定竖回来后退出全屏。
 *
 * 能锁方向就锁（Android Chrome / WebView）；锁不上时用 CSS 旋转兜底。
 * 全屏翻转走「解锁 → 系统跟到新一侧 → 再锁回」，避免中间闪过竖屏帧。
 */

const SIDE_GAMMA = 45
const PORTRAIT_BETA = 55
const PORTRAIT_GAMMA = 30
// 某一侧横屏稳定这么久才算数（翻手机会经过竖屏）
const SIDE_STABLE_MS = 280
// 全屏里稳定竖着拿这么久才判定为转回竖屏
const PORTRAIT_EXIT_MS = 700

export function getFullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null
}

// 部分内核虽然有 API 但会拒绝，返回 false 时调用方要走 CSS 旋转兜底
export async function lockLandscape() {
  const orientation = screen.orientation
  if (!orientation || typeof orientation.lock !== 'function') return false
  try {
    await orientation.lock('landscape')
    return true
  } catch (e) {
    return false
  }
}

export function unlockOrientation() {
  try {
    if (screen.orientation && typeof screen.orientation.unlock === 'function') {
      screen.orientation.unlock()
    }
  } catch (e) {}
}

export function isPortraitViewport() {
  return document.documentElement.clientHeight > document.documentElement.clientWidth
}

// 按当前视口重算旋转尺寸（不缓存），转屏后重新调用即可对齐
export function rotateToLandscape(el) {
  if (!el || !el.style) return
  const vw = document.documentElement.clientWidth
  const vh = document.documentElement.clientHeight
  let stageW = vh
  let stageH = vw
  const aspect = 16 / 9
  if (stageW / stageH > aspect) stageW = stageH * aspect
  else stageH = stageW / aspect

  const offsetX = Math.max(0, Math.round((vw - stageH) / 2))
  const offsetY = Math.max(0, Math.round((vh - stageW) / 2))

  el.style.width = `${Math.round(stageW)}px`
  el.style.height = `${Math.round(stageH)}px`
  el.style.transformOrigin = '0 0'
  el.style.transform = `translate(${offsetX}px, ${offsetY}px) rotate(90deg) translate(0, ${-Math.round(
    stageH
  )}px)`
  el.style.borderRadius = '0'
}

export function clearLandscapeRotate(el) {
  if (!el || !el.style) return
  el.style.width = ''
  el.style.height = ''
  el.style.transformOrigin = ''
  el.style.transform = ''
  el.style.borderRadius = ''
}

// 握持方向监听：稳定横屏后上报侧向，稳定竖屏后上报 onPortrait
export function createHeldOrientationWatcher({ onLandscapeSide, onPortrait } = {}) {
  let running = false
  let reportedSide = ''
  let candidateSide = ''
  let candidateSince = 0
  let portraitSince = 0

  function reset() {
    reportedSide = ''
    candidateSide = ''
    candidateSince = 0
    portraitSince = 0
  }

  function handle(event) {
    const beta = Number(event && event.beta) || 0
    const gamma = Number(event && event.gamma) || 0
    const now = Date.now()

    // 竖着拿：beta 接近 90、gamma 接近 0
    if (Math.abs(beta) > PORTRAIT_BETA && Math.abs(gamma) < PORTRAIT_GAMMA) {
      candidateSide = ''
      candidateSince = 0
      if (!portraitSince) {
        portraitSince = now
      } else if (now - portraitSince >= PORTRAIT_EXIT_MS) {
        portraitSince = 0
        if (typeof onPortrait === 'function') onPortrait()
      }
      return
    }
    portraitSince = 0

    // 平放、斜放都不算数，只认明确的左右两侧横屏
    const side = Math.abs(gamma) > SIDE_GAMMA ? (gamma > 0 ? 'positive' : 'negative') : ''
    if (!side) {
      candidateSide = ''
      candidateSince = 0
      return
    }
    if (side !== candidateSide) {
      candidateSide = side
      candidateSince = now
      return
    }
    if (now - candidateSince >= SIDE_STABLE_MS && side !== reportedSide) {
      reportedSide = side
      if (typeof onLandscapeSide === 'function') onLandscapeSide(side)
    }
  }

  return {
    start() {
      if (running || typeof window === 'undefined') return
      if (!('DeviceOrientationEvent' in window)) return
      running = true
      reset()
      window.addEventListener('deviceorientation', handle)
    },
    stop() {
      if (!running) return
      running = false
      window.removeEventListener('deviceorientation', handle)
      reset()
    },
  }
}
