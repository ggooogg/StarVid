import {
  getFullscreenElement,
  lockLandscape,
  unlockOrientation,
  isPortraitViewport,
  rotateToLandscape,
  clearLandscapeRotate,
  createHeldOrientationWatcher,
} from '../lib/playerOrientation'

const FS_ICON_EXPAND =
  '<i class="art-icon" style="display:flex"><svg width="22" height="22" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 3H3v5M14 3h5v5M8 19H3v-5M14 19h5v-5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></i>'
const FS_ICON_SHRINK =
  '<i class="art-icon" style="display:flex"><svg width="22" height="22" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 8h5V3M19 8h-5V3M3 14h5v5M19 14h-5v5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></i>'

export function usePlayerOrientation({ artRef, playerWrapRef, getPlayer, setPlayer }) {
  // 全屏规则：点全屏直接横屏；全屏中翻到另一侧要无缝跟随；稳定竖回来后退出全屏
  let fsActive = false
  let fsLocked = false
  let fsSide = ''
  let fsRotatedEl = null
  let fsRelockTimer = 0
  let fsVerifyTimer = 0

  const heldWatcher = createHeldOrientationWatcher({
    onLandscapeSide: (side) => handleHeldSide(side),
    onPortrait: () => handleHeldPortrait(),
  })

  // 锁上横屏就交给系统；没锁上就用 CSS 把舞台转成横屏
  function syncFullscreenLayout() {
    const stage = artRef.value
    if (!fsActive || !stage) return
    if (fsLocked || !isPortraitViewport()) {
      clearLandscapeRotate(stage)
      fsRotatedEl = null
    } else {
      rotateToLandscape(stage)
      fsRotatedEl = stage
    }
    // Artplayer 没有 resize() 方法，用内置 resize 事件触发它重算尺寸
    const player = getPlayer()
    if (player) player.emit('resize')
  }

  // 转屏期间 resize 会连续触发，用一帧合并，避免出现「先竖屏、再横屏」的中间帧
  let fsLayoutFrame = 0

  function handleViewportChange() {
    if (!fsActive) return
    if (fsLayoutFrame) cancelAnimationFrame(fsLayoutFrame)
    fsLayoutFrame = requestAnimationFrame(() => {
      fsLayoutFrame = 0
      if (fsActive) syncFullscreenLayout()
    })
  }

  function requestElementFullscreen(el) {
    if (!el) return false
    const request = el.requestFullscreen || el.webkitRequestFullscreen
    if (!request) return false
    try {
      const result = request.call(el)
      if (result && typeof result.catch === 'function') result.catch(() => {})
    } catch (e) {
      return false
    }
    return true
  }

  // 整块播放器舞台（含加载遮罩）一起进全屏
  function enterLandscapeFullscreen() {
    const stage = playerWrapRef.value
    if (!stage) return
    if (requestElementFullscreen(stage)) return
    // iPhone Safari 没有元素全屏：交给原生 video 全屏，方向由系统接管，最稳
    const player = getPlayer()
    const video = player && player.video
    if (video && typeof video.webkitEnterFullscreen === 'function') {
      try {
        video.webkitEnterFullscreen()
      } catch (e) {}
    }
  }

  function exitLandscapeFullscreen() {
    const exit = document.exitFullscreen || document.webkitExitFullscreen
    if (getFullscreenElement() && exit) {
      try {
        const result = exit.call(document)
        if (result && typeof result.catch === 'function') result.catch(() => {})
      } catch (e) {}
      return
    }
    const player = getPlayer()
    const video = player && player.video
    if (video && video.webkitDisplayingFullscreen && video.webkitExitFullscreen) {
      try {
        video.webkitExitFullscreen()
      } catch (e) {}
    }
  }

  function toggleLandscapeFullscreen() {
    if (fsActive || getFullscreenElement()) exitLandscapeFullscreen()
    else enterLandscapeFullscreen()
  }

  async function handlePlayerFullscreen(active) {
    const next = Boolean(active)
    if (next === fsActive) {
      syncFullscreenControl()
      return
    }
    fsActive = next
    clearTimeout(fsRelockTimer)
    heldWatcher.stop()
    fsSide = ''
    syncFullscreenControl()
    clearTimeout(fsVerifyTimer)

    if (fsActive) {
      // 进全屏就是横屏：能锁就锁，锁不上再 CSS 旋转兜底
      fsLocked = await lockLandscape()
      if (!fsActive) return // 等待锁定的过程中已经退出全屏
      syncFullscreenLayout()
      heldWatcher.start()
      if (fsLocked) {
        // 有的内核 lock() 会 resolve 但屏幕其实没转，隔一会儿核对一次，没转就退到 CSS 旋转
        fsVerifyTimer = setTimeout(() => {
          if (!fsActive || !fsLocked) return
          if (isPortraitViewport()) {
            fsLocked = false
            syncFullscreenLayout()
          }
        }, 520)
      }
      return
    }

    unlockOrientation()
    clearTimeout(fsVerifyTimer)
    if (fsRotatedEl) clearLandscapeRotate(fsRotatedEl)
    fsRotatedEl = null
    fsLocked = false
    if (fsLayoutFrame) {
      cancelAnimationFrame(fsLayoutFrame)
      fsLayoutFrame = 0
    }
    const player = getPlayer()
    if (player) player.emit('resize')
  }

  // 全屏中翻到另一侧：解锁让系统跟过去，再锁回来（直接重锁会停在原来那侧）
  function handleHeldSide(side) {
    if (!fsActive || !fsLocked) return
    if (!fsSide) {
      fsSide = side // 第一次稳定采样只做基准，不触发翻转
      return
    }
    if (side === fsSide) return
    fsSide = side
    unlockOrientation()
    fsLocked = false
    clearTimeout(fsRelockTimer)
    fsRelockTimer = setTimeout(async () => {
      if (!fsActive) return
      fsLocked = await lockLandscape()
      syncFullscreenLayout()
    }, 260)
  }

  // 全屏中稳定竖回来 → 退出全屏；只在横着拿过之后生效，避免刚进全屏就被踢出
  function handleHeldPortrait() {
    if (!fsActive || !fsSide) return
    exitLandscapeFullscreen()
  }

  // 浏览器原生全屏状态（ESC、返回、系统手势）变化时同步
  function handleFullscreenChangeEvent() {
    handlePlayerFullscreen(Boolean(getFullscreenElement()))
  }

  let fsControlEl = null

  function syncFullscreenControl() {
    if (!fsControlEl) return
    const active = fsActive || Boolean(getFullscreenElement())
    fsControlEl.innerHTML = active ? FS_ICON_SHRINK : FS_ICON_EXPAND
  }

  function bindFullscreenControl(control) {
    fsControlEl = control
    syncFullscreenControl()
  }

  function cleanupPlayer() {
    fsControlEl = null
    const player = getPlayer()
    if (player) {
      try {
        if (player.video && player.video.hls) player.video.hls.destroy()
        player.destroy()
      } catch (e) {
      }
      setPlayer(null)
    }
  }

  function startListening() {
    window.addEventListener('resize', handleViewportChange)
    window.addEventListener('orientationchange', handleViewportChange)
    document.addEventListener('fullscreenchange', handleFullscreenChangeEvent)
    document.addEventListener('webkitfullscreenchange', handleFullscreenChangeEvent)
    if (screen.orientation && typeof screen.orientation.addEventListener === 'function') {
      screen.orientation.addEventListener('change', handleViewportChange)
    }
  }

  function stopListening() {
    window.removeEventListener('resize', handleViewportChange)
    window.removeEventListener('orientationchange', handleViewportChange)
    document.removeEventListener('fullscreenchange', handleFullscreenChangeEvent)
    document.removeEventListener('webkitfullscreenchange', handleFullscreenChangeEvent)
    if (screen.orientation && typeof screen.orientation.removeEventListener === 'function') {
      screen.orientation.removeEventListener('change', handleViewportChange)
    }
  }

  function releaseOrientation() {
    unlockOrientation()
  }

  function cleanupOrientation() {
    clearTimeout(fsRelockTimer)
    clearTimeout(fsVerifyTimer)
    if (fsLayoutFrame) {
      cancelAnimationFrame(fsLayoutFrame)
      fsLayoutFrame = 0
    }
    heldWatcher.stop()
    unlockOrientation()
    if (fsRotatedEl) clearLandscapeRotate(fsRotatedEl)
    fsRotatedEl = null
    fsActive = false
    fsLocked = false
  }

  return {
    fsIconExpand: FS_ICON_EXPAND,
    toggleLandscapeFullscreen,
    handleViewportChange,
    bindFullscreenControl,
    cleanupPlayer,
    startListening,
    stopListening,
    releaseOrientation,
    cleanupOrientation,
  }
}
