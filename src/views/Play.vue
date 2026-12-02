<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Artplayer from 'artplayer'
import Hls from 'hls.js'
import Icon from '../components/ui/Icon.vue'
import { useSettingsStore } from '../stores/settings'
import { useFavoritesStore } from '../stores/favorites'
import { aggregatedSearch, getVideoDetail } from '../lib/videoSearch'
import {
  probeSource,
  sourceInfoKey,
  calculateSourceScore,
  normalizeScoreInputs,
} from '../lib/videoQuality'
import { CustomHlsJsLoader } from '../lib/hlsAdFilter'
import { processImageUrl } from '../lib/imageProxy'
import { searchUrl } from '../lib/nav'
import { usePlayerOrientation } from '../composables/usePlayerOrientation'
import {
  getPlayRecord,
  savePlayRecord,
  deletePlayRecord,
  getSkipConfig,
  saveSkipConfig,
  deleteSkipConfig,
} from '../lib/playRecords'
import { getSelectedSources } from '../data/apiSites'
import EpisodeSelector from '../components/EpisodeSelector.vue'

const route = useRoute()
const router = useRouter()
const settings = useSettingsStore()
const favStore = useFavoritesStore()

let abortController = null
let isCancelled = false

const loading = ref(true)
const loadingStage = ref('searching')
const STAGE_ICONS = { searching: 'search', fetching: 'film', preferring: 'lightning', ready: 'video-play' }
const loadingMessage = ref('正在搜索播放源...')
const error = ref('')
const detail = ref(null)

const videoTitle = ref(String(route.query.title || ''))
const videoYear = ref(String(route.query.year || ''))
const videoCover = ref('')
const videoDoubanId = ref(0)
const currentSource = ref(String(route.query.source || ''))
const currentId = ref(String(route.query.id || ''))
const searchType = String(route.query.stype || '')

const currentEpisodeIndex = ref(0)
const videoUrl = ref('')

const availableSources = ref([])
const sourceSearchLoading = ref(false)
const sourceSearchError = ref('')

const precomputedVideoInfo = ref(new Map())

const isVideoLoading = ref(true)
const videoLoadingStage = ref('initing')

const isSelectorCollapsed = ref(false)

const totalEpisodes = computed(() => detail.value?.episodes_urls?.length || 0)
const favorited = computed(() => (currentId.value ? favStore.isFav(currentId.value) : false))

const artRef = ref(null)
const playerWrapRef = ref(null)
let artPlayer = null
let resumeTime = 0
let lastVolume = 0.7
let lastPlaybackRate = 1.0
let lastSaveTime = 0
let lastSkipCheck = 0
let wakeLock = null

const {
  fsIconExpand,
  toggleLandscapeFullscreen,
  handleViewportChange,
  bindFullscreenControl,
  cleanupPlayer,
  startListening: startOrientationListeners,
  stopListening: stopOrientationListeners,
  releaseOrientation,
  cleanupOrientation,
} = usePlayerOrientation({
  artRef,
  playerWrapRef,
  getPlayer: () => artPlayer,
  setPlayer: (player) => {
    artPlayer = player
  },
})

// outro_time 为负值，表示距结尾的秒数
const skipConfig = ref({ enable: false, intro_time: 0, outro_time: 0 })

function syncPlayRoute(newDetail, fallbackTitle = newDetail.title) {
  router.replace({
    path: '/play',
    query: {
      source: newDetail.source,
      id: newDetail.id,
      title: newDetail.title || fallbackTitle,
      year: newDetail.year || undefined,
    },
  })
}

function formatTime(seconds) {
  if (!seconds) return '00:00'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.round(seconds % 60)
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h === 0 ? `${mm}:${ss}` : `${String(h).padStart(2, '0')}:${mm}:${ss}`
}

async function preferBestSource(sources) {
  if (sources.length === 1) return sources[0]

  const batchSize = Math.ceil(sources.length / 2)
  const allResults = []
  for (let start = 0; start < sources.length; start += batchSize) {
    const batch = sources.slice(start, start + batchSize)
    const batchResults = await Promise.all(
      batch.map(async (source) => {
        // 直连 m3u8 测速，视频流不经代理
        const testResult = await probeSource(source)
        if (!testResult || testResult.hasError) return null
        return { source, testResult }
      })
    )
    allResults.push(...batchResults)
  }

  const infoMap = new Map()
  allResults.forEach((result) => {
    if (result) infoMap.set(sourceInfoKey(result.source), result.testResult)
  })
  precomputedVideoInfo.value = infoMap

  const successful = allResults.filter(Boolean)
  if (successful.length === 0) return sources[0]

  const { maxSpeed, minPing, maxPing } = normalizeScoreInputs(successful)

  const withScore = successful.map((r) => ({
    ...r,
    score: calculateSourceScore(r.testResult, maxSpeed, minPing, maxPing),
  }))
  withScore.sort((a, b) => b.score - a.score)
  return withScore[0].source
}

async function fetchSourcesData(query, signal) {
  sourceSearchLoading.value = true
  try {
    const results = await aggregatedSearch(query.trim(), getSelectedSources(), signal)
    const filtered = results.filter(
      (r) =>
        r.title.replaceAll(' ', '').toLowerCase() ===
          videoTitle.value.replaceAll(' ', '').toLowerCase() &&
        (videoYear.value ? r.year.toLowerCase() === videoYear.value.toLowerCase() : true) &&
        (searchType
          ? (searchType === 'tv' && r.episodes > 1) ||
            (searchType === 'movie' && r.episodes === 1)
          : true) &&
        (r.episodes_urls?.length || 0) > 0
    )
    availableSources.value = filtered
    return filtered
  } catch (e) {
    sourceSearchError.value = e?.message || '搜索失败'
    availableSources.value = []
    return []
  } finally {
    sourceSearchLoading.value = false
  }
}

async function fetchSourceDetail(source, id, signal) {
  try {
    const d = await getVideoDetail(source, id, signal)
    if (!d) return []
    availableSources.value = [d]
    return [d]
  } catch (e) {
    return []
  } finally {
    sourceSearchLoading.value = false
  }
}

async function initAll() {
  if (isCancelled) return
  if (!currentSource.value && !currentId.value && !videoTitle.value) {
    error.value = '缺少必要参数'
    loading.value = false
    return
  }
  loading.value = true
  const hasTarget = currentSource.value && currentId.value
  loadingStage.value = hasTarget ? 'fetching' : 'searching'
  loadingMessage.value = hasTarget ? '正在获取视频详情...' : '正在搜索播放源...'

  abortController = new AbortController()
  const signal = abortController.signal

  let sourcesInfo = videoTitle.value ? await fetchSourcesData(videoTitle.value, signal) : []
  if (isCancelled) return
  if (
    hasTarget &&
    !sourcesInfo.some((s) => s.source === currentSource.value && s.id === currentId.value)
  ) {
    const detailInfo = await fetchSourceDetail(currentSource.value, currentId.value, signal)
    if (isCancelled) return
    if (detailInfo.length) {
      sourcesInfo = sourcesInfo.length ? [...detailInfo, ...sourcesInfo] : detailInfo
      availableSources.value = sourcesInfo
      if (!videoTitle.value && detailInfo[0].title) {
        videoTitle.value = detailInfo[0].title
        fetchSourcesData(detailInfo[0].title, signal).then((more) => {
          if (isCancelled) return
          if (more.length) {
            const seen = new Set(sourcesInfo.map((s) => `${s.source}_${s.id}`))
            availableSources.value = [
              ...sourcesInfo,
              ...more.filter((m) => !seen.has(`${m.source}_${m.id}`)),
            ]
          } else {
            availableSources.value = sourcesInfo
          }
        })
      }
    }
  }
  if (isCancelled) return
  if (sourcesInfo.length === 0) {
    error.value = '未找到匹配结果'
    loading.value = false
    return
  }

  let detailData = sourcesInfo[0]
  if (hasTarget) {
    const target = sourcesInfo.find(
      (s) => s.source === currentSource.value && s.id === currentId.value
    )
    if (target) {
      detailData = target
    } else {
      error.value = '未找到匹配结果'
      loading.value = false
      return
    }
  } else if (settings.optimization) {
    loadingStage.value = 'preferring'
    loadingMessage.value = '正在优选最佳播放源...'
    detailData = await preferBestSource(sourcesInfo)
    if (isCancelled) return
  }

  currentSource.value = detailData.source
  currentId.value = detailData.id
  videoYear.value = detailData.year
  videoTitle.value = detailData.title || videoTitle.value
  videoCover.value = detailData.poster
  videoDoubanId.value = detailData.douban_id || 0
  detail.value = detailData

  const record = getPlayRecord(detailData.source, detailData.id)
  if (record) {
    const targetIndex = (record.index || 1) - 1
    if (targetIndex >= 0 && targetIndex < detailData.episodes_urls.length) {
      currentEpisodeIndex.value = targetIndex
    }
    resumeTime = record.play_time || 0
  }
  if (currentEpisodeIndex.value >= detailData.episodes_urls.length) {
    currentEpisodeIndex.value = 0
  }

  const cfg = getSkipConfig(detailData.source, detailData.id)
  if (cfg) skipConfig.value = cfg

  if (isCancelled) return
  syncPlayRoute(detailData)

  loadingStage.value = 'ready'
  loadingMessage.value = '准备就绪，即将开始播放...'
  setTimeout(() => {
    if (isCancelled) return
    loading.value = false
  }, 600)
}

async function handleSourceChange(newSource, newId, newTitle) {
  try {
    videoLoadingStage.value = 'sourceChanging'
    isVideoLoading.value = true

    const currentPlayTime = artPlayer?.currentTime || 0

    if (currentSource.value && currentId.value) {
      deletePlayRecord(currentSource.value, currentId.value)
      deleteSkipConfig(currentSource.value, currentId.value)
      saveSkipConfig(newSource, newId, skipConfig.value)
    }

    const newDetail = availableSources.value.find(
      (s) => s.source === newSource && s.id === newId
    )
    if (!newDetail) {
      error.value = '未找到匹配结果'
      return
    }

    let targetIndex = currentEpisodeIndex.value
    if (!newDetail.episodes_urls || targetIndex >= newDetail.episodes_urls.length) {
      targetIndex = 0
    }
    if (targetIndex !== currentEpisodeIndex.value) {
      resumeTime = 0
    } else if (!resumeTime && currentPlayTime > 1) {
      resumeTime = currentPlayTime
    }

    syncPlayRoute(newDetail, newTitle)

    videoTitle.value = newDetail.title || newTitle
    videoYear.value = newDetail.year
    videoCover.value = newDetail.poster
    videoDoubanId.value = newDetail.douban_id || 0
    currentSource.value = newSource
    currentId.value = newId
    detail.value = newDetail
    currentEpisodeIndex.value = targetIndex
  } catch (e) {
    isVideoLoading.value = false
    error.value = e?.message || '换源失败'
  }
}

function handleEpisodeChange(index) {
  if (index >= 0 && index < totalEpisodes.value) {
    if (artPlayer && !artPlayer.paused) saveCurrentPlayProgress()
    currentEpisodeIndex.value = index
  }
}

function handleNextEpisode() {
  if (detail.value && currentEpisodeIndex.value < totalEpisodes.value - 1) {
    if (artPlayer && !artPlayer.paused) saveCurrentPlayProgress()
    currentEpisodeIndex.value += 1
  }
}

function handlePreviousEpisode() {
  if (detail.value && currentEpisodeIndex.value > 0) {
    if (artPlayer && !artPlayer.paused) saveCurrentPlayProgress()
    currentEpisodeIndex.value -= 1
  }
}

// 每 5 秒或暂停 / 切集时保存进度
function saveCurrentPlayProgress() {
  if (!artPlayer || !currentSource.value || !currentId.value || !detail.value) return
  const currentTime = artPlayer.currentTime || 0
  const duration = artPlayer.duration || 0
  if (currentTime < 1 || !duration) return
  savePlayRecord(currentSource.value, currentId.value, {
    title: videoTitle.value,
    source_name: detail.value.source_name || '',
    year: detail.value.year || '',
    cover: detail.value.poster || '',
    index: currentEpisodeIndex.value + 1,
    total_episodes: totalEpisodes.value || 1,
    play_time: Math.floor(currentTime),
    total_time: Math.floor(duration),
    save_time: Date.now(),
  })
  lastSaveTime = Date.now()
}

function handleToggleFavorite() {
  if (!detail.value || !currentId.value) return
  favStore.toggle({
    id: currentId.value,
    title: videoTitle.value,
    poster: detail.value.poster || '',
    year: detail.value.year || '',
    source: currentSource.value,
    source_name: detail.value.source_name || '',
    total_episodes: totalEpisodes.value || 1,
  })
}

function handleSkipConfigChange(newConfig) {
  if (!currentSource.value || !currentId.value) return
  skipConfig.value = newConfig
  if (!newConfig.enable && !newConfig.intro_time && !newConfig.outro_time) {
    deleteSkipConfig(currentSource.value, currentId.value)
  } else {
    saveSkipConfig(currentSource.value, currentId.value, newConfig)
  }
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen')
    }
  } catch (e) {
  }
}

async function releaseWakeLock() {
  try {
    if (wakeLock) {
      await wakeLock.release()
      wakeLock = null
    }
  } catch (e) {
  }
}

// 浏览器会拦截带声音的自动播放：被拦时先静音播放，用户首次触摸后再恢复声音
let autoPlayPending = false
let unmuteBound = false

function bindUnmuteOnFirstGesture() {
  if (unmuteBound) return
  unmuteBound = true
  const handler = () => {
    document.removeEventListener('pointerdown', handler, true)
    document.removeEventListener('touchstart', handler, true)
    document.removeEventListener('click', handler, true)
    unmuteBound = false
    if (!artPlayer) return
    artPlayer.muted = false
    if (Math.abs(artPlayer.volume - lastVolume) > 0.01) artPlayer.volume = lastVolume
  }
  document.addEventListener('pointerdown', handler, true)
  document.addEventListener('touchstart', handler, true)
  document.addEventListener('click', handler, true)
}

async function tryAutoplay() {
  if (!artPlayer || !artPlayer.paused) return
  try {
    await artPlayer.play()
  } catch (e) {
    try {
      artPlayer.muted = true
      await artPlayer.play()
      bindUnmuteOnFirstGesture()
    } catch (err) {}
  }
}

function ensureVideoSource(video, url) {
  if (!video || !url) return
  const sources = Array.from(video.getElementsByTagName('source'))
  if (!sources.some((s) => s.src === url)) {
    sources.forEach((s) => s.remove())
    const el = document.createElement('source')
    el.src = url
    video.appendChild(el)
  }
  video.disableRemotePlayback = false
  if (video.hasAttribute('disableRemotePlayback')) {
    video.removeAttribute('disableRemotePlayback')
  }
}

// 非 WebKit 直接切 url；WebKit 重建实例以挂载自定义 hls 加载器
function createPlayer() {
  if (!videoUrl.value || loading.value || !artRef.value) return
  if (
    !detail.value ||
    currentEpisodeIndex.value >= totalEpisodes.value ||
    currentEpisodeIndex.value < 0
  ) {
    error.value = `选集索引无效，当前共 ${totalEpisodes.value} 集`
    return
  }

  const isWebkit = typeof window.webkitConvertPointFromNodeToPage === 'function'

  // 换集 / 换源后不用再点一次播放，等新地址 canplay 直接开播
  autoPlayPending = true

  if (!isWebkit && artPlayer) {
    artPlayer.switch = videoUrl.value
    artPlayer.title = `${videoTitle.value} - 第${currentEpisodeIndex.value + 1}集`
    artPlayer.poster = videoCover.value
    if (artPlayer.video) ensureVideoSource(artPlayer.video, videoUrl.value)
    return
  }

  cleanupPlayer()

  try {
    Artplayer.PLAYBACK_RATE = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]
    Artplayer.USE_RAF = true

    artPlayer = new Artplayer({
      container: artRef.value,
      url: videoUrl.value,
      poster: videoCover.value,
      volume: 0.7,
      isLive: false,
      muted: false,
      autoplay: true,
      pip: true,
      autoSize: false,
      autoMini: false,
      screenshot: false,
      setting: true,
      loop: false,
      flip: false,
      playbackRate: true,
      aspectRatio: false,
      // 全屏与方向由本页接管，内置 autoOrientation 在翻转后不会重新对齐，会来回抖动
      fullscreen: false,
      fullscreenWeb: false,
      autoOrientation: false,
      subtitleOffset: false,
      miniProgressBar: false,
      mutex: true,
      playsInline: true,
      autoPlayback: false,
      airplay: true,
      theme: '#22c55e',
      lang: 'zh-cn',
      hotkey: false,
      fastForward: true,
      lock: true,
      moreVideoAttr: { crossOrigin: 'anonymous' },
      customType: {
        m3u8: function (video, url) {
          if (video.hls) video.hls.destroy()
          const hls = new Hls({
            debug: false,
            enableWorker: true,
            lowLatencyMode: true,
            maxBufferLength: 30,
            backBufferLength: 30,
            maxBufferSize: 60 * 1000 * 1000,
            loader: settings.adFilter ? CustomHlsJsLoader : Hls.DefaultConfig.loader,
          })
          hls.loadSource(url)
          hls.attachMedia(video)
          video.hls = hls
          ensureVideoSource(video, url)
          hls.on(Hls.Events.ERROR, function (_event, data) {
            if (data.fatal) {
              switch (data.type) {
                case Hls.ErrorTypes.NETWORK_ERROR:
                  hls.startLoad()
                  break
                case Hls.ErrorTypes.MEDIA_ERROR:
                  hls.recoverMediaError()
                  break
                default:
                  hls.destroy()
                  break
              }
            }
          })
        },
      },
      settings: [
        {
          html: '去广告',
          icon: '<text x="50%" y="50%" font-size="20" font-weight="bold" text-anchor="middle" dominant-baseline="middle" fill="#ffffff">AD</text>',
          tooltip: settings.adFilter ? '已开启' : '已关闭',
          onClick() {
            const newVal = !settings.adFilter
            settings.adFilter = newVal
            return newVal ? '当前开启' : '当前关闭'
          },
        },
        {
          name: '跳过片头片尾',
          html: '跳过片头片尾',
          switch: skipConfig.value.enable,
          onSwitch: function (item) {
            handleSkipConfigChange({ ...skipConfig.value, enable: !item.switch })
            return !item.switch
          },
        },
        {
          html: '删除跳过配置',
          onClick: function () {
            handleSkipConfigChange({ enable: false, intro_time: 0, outro_time: 0 })
            return ''
          },
        },
        {
          name: '设置片头',
          html: '设置片头',
          icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="5" cy="12" r="2" fill="#ffffff"/><path d="M9 12L17 12" stroke="#ffffff" stroke-width="2"/><path d="M17 6L17 18" stroke="#ffffff" stroke-width="2"/></svg>',
          tooltip:
            skipConfig.value.intro_time === 0
              ? '设置片头时间'
              : formatTime(skipConfig.value.intro_time),
          onClick: function () {
            const t = artPlayer?.currentTime || 0
            if (t > 0) {
              handleSkipConfigChange({ ...skipConfig.value, intro_time: t })
              return formatTime(t)
            }
          },
        },
        {
          name: '设置片尾',
          html: '设置片尾',
          icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M7 6L7 18" stroke="#ffffff" stroke-width="2"/><path d="M7 12L15 12" stroke="#ffffff" stroke-width="2"/><circle cx="19" cy="12" r="2" fill="#ffffff"/></svg>',
          tooltip:
            skipConfig.value.outro_time >= 0
              ? '设置片尾时间'
              : `-${formatTime(-skipConfig.value.outro_time)}`,
          onClick: function () {
            const outro = -((artPlayer?.duration || 0) - (artPlayer?.currentTime || 0)) || 0
            if (outro < 0) {
              handleSkipConfigChange({ ...skipConfig.value, outro_time: outro })
              return `-${formatTime(-outro)}`
            }
          },
        },
      ],
      controls: [
        {
          position: 'left',
          index: 13,
          html: '<i class="art-icon" style="display:flex"><svg width="22" height="22" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" fill="currentColor"/></svg></i>',
          tooltip: '播放下一集',
          click: function () {
            handleNextEpisode()
          },
        },
        {
          name: 'landscapeScreen',
          position: 'right',
          index: 70,
          html: fsIconExpand,
          tooltip: '全屏',
          mounted: bindFullscreenControl,
          click: function () {
            toggleLandscapeFullscreen()
          },
        },
      ],
    })

    artPlayer.on('ready', () => {
      error.value = ''
      if (artPlayer && !artPlayer.paused) requestWakeLock()
    })

    artPlayer.on('play', requestWakeLock)

    artPlayer.on('pause', () => {
      releaseWakeLock()
      saveCurrentPlayProgress()
    })

    artPlayer.on('video:volumechange', () => {
      lastVolume = artPlayer.volume
    })
    artPlayer.on('video:ratechange', () => {
      lastPlaybackRate = artPlayer.playbackRate
    })

    artPlayer.on('video:canplay', () => {
      if (resumeTime > 0) {
        // 距结尾不足 2 秒时向前回退，避免刚恢复就触发结束
        const duration = artPlayer.duration || 0
        const target = duration && resumeTime >= duration - 2 ? Math.max(0, duration - 5) : resumeTime
        try {
          artPlayer.currentTime = target
        } catch {}
      }
      resumeTime = 0

      setTimeout(() => {
        if (!artPlayer) return
        if (Math.abs(artPlayer.volume - lastVolume) > 0.01) {
          artPlayer.volume = lastVolume
        }
        if (Math.abs(artPlayer.playbackRate - lastPlaybackRate) > 0.01 && isWebkit) {
          artPlayer.playbackRate = lastPlaybackRate
        }
        artPlayer.notice.show = ''
      }, 0)

      isVideoLoading.value = false

      // autoplay 已启动时无需处理；被拦截时补一次（必要时先静音）
      if (autoPlayPending) {
        autoPlayPending = false
        tryAutoplay()
      }
    })

    artPlayer.on('video:timeupdate', () => {
      const now = Date.now()
      if (now - lastSaveTime > 5000) {
        saveCurrentPlayProgress()
        lastSaveTime = now
      }

      if (!skipConfig.value.enable) return
      if (now - lastSkipCheck < 1500) return
      lastSkipCheck = now

      const currentTime = artPlayer.currentTime || 0
      const duration = artPlayer.duration || 0

      if (skipConfig.value.intro_time > 0 && currentTime < skipConfig.value.intro_time) {
        artPlayer.currentTime = skipConfig.value.intro_time
        artPlayer.notice.show = `已跳过片头 (${formatTime(skipConfig.value.intro_time)})`
      }

      if (
        skipConfig.value.outro_time < 0 &&
        duration > 0 &&
        currentTime > duration + skipConfig.value.outro_time
      ) {
        if (currentEpisodeIndex.value < totalEpisodes.value - 1) {
          handleNextEpisode()
        } else {
          artPlayer.pause()
        }
        artPlayer.notice.show = `已跳过片尾 (${formatTime(skipConfig.value.outro_time)})`
      }
    })

    artPlayer.on('video:ended', () => {
      releaseWakeLock()
      if (detail.value && currentEpisodeIndex.value < totalEpisodes.value - 1) {
        setTimeout(() => {
          currentEpisodeIndex.value += 1
        }, 1000)
      }
    })

    if (artPlayer?.video) ensureVideoSource(artPlayer.video, videoUrl.value)
  } catch (e) {
    console.error('创建播放器失败:', e)
    error.value = '播放器初始化失败'
  }
}

watch(
  [detail, currentEpisodeIndex],
  ([d, idx]) => {
    if (!d || !d.episodes_urls || idx >= d.episodes_urls.length) {
      videoUrl.value = ''
      return
    }
    // 播放地址直连，hls.js 内部 key / 分片同样直连
    const newUrl = d.episodes_urls[idx] || ''
    if (newUrl !== videoUrl.value) videoUrl.value = newUrl
  },
  { immediate: true }
)

watch([videoUrl, loading], async ([url, isLoading]) => {
  if (!url || isLoading) return
  await nextTick()
  createPlayer()
})

watch(
  () => settings.adFilter,
  async () => {
    if (!artPlayer) return
    resumeTime = artPlayer.currentTime
    cleanupPlayer()
    await nextTick()
    createPlayer()
  }
)

/**
 * 全局快捷键：Alt+←/→ 切集；←/→ 快退/快进 10s；↑/↓ 音量；空格 播放暂停；f 全屏。
 * 输入框内不触发。
 */
function handleKeyboardShortcuts(e) {
  const tag = e.target?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA') return

  if (e.altKey && e.key === 'ArrowLeft') {
    handlePreviousEpisode()
    e.preventDefault()
    return
  }
  if (e.altKey && e.key === 'ArrowRight') {
    handleNextEpisode()
    e.preventDefault()
    return
  }
  if (!artPlayer) return
  if (e.key === 'ArrowLeft' && artPlayer.currentTime > 5) {
    artPlayer.currentTime -= 10
    e.preventDefault()
  } else if (e.key === 'ArrowRight' && artPlayer.currentTime < artPlayer.duration - 5) {
    artPlayer.currentTime += 10
    e.preventDefault()
  } else if (e.key === 'ArrowUp') {
    if (artPlayer.volume < 1) {
      artPlayer.volume = Math.round((artPlayer.volume + 0.1) * 10) / 10
      artPlayer.notice.show = `音量: ${Math.round(artPlayer.volume * 100)}`
    }
    e.preventDefault()
  } else if (e.key === 'ArrowDown') {
    if (artPlayer.volume > 0) {
      artPlayer.volume = Math.round((artPlayer.volume - 0.1) * 10) / 10
      artPlayer.notice.show = `音量: ${Math.round(artPlayer.volume * 100)}`
    }
    e.preventDefault()
  } else if (e.key === ' ') {
    artPlayer.toggle()
    e.preventDefault()
  } else if (e.key === 'f' || e.key === 'F') {
    toggleLandscapeFullscreen()
    e.preventDefault()
  }
}

function handleBeforeUnload() {
  saveCurrentPlayProgress()
  releaseWakeLock()
  releaseOrientation()
  cleanupPlayer()
}

function handleVisibilityChange() {
  if (document.visibilityState === 'hidden') {
    saveCurrentPlayProgress()
    releaseWakeLock()
  } else if (document.visibilityState === 'visible') {
    if (artPlayer && !artPlayer.paused) requestWakeLock()
    // 后台期间可能转过手机 / 改过分屏，回到前台按当前视口重算一次
    handleViewportChange()
  }
}

onMounted(() => {
  document.addEventListener('keydown', handleKeyboardShortcuts)
  window.addEventListener('beforeunload', handleBeforeUnload)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  startOrientationListeners()
  initAll()
})

onBeforeUnmount(() => {
  isCancelled = true
  if (abortController) {
    abortController.abort()
    abortController = null
  }
  document.removeEventListener('keydown', handleKeyboardShortcuts)
  window.removeEventListener('beforeunload', handleBeforeUnload)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  stopOrientationListeners()
  // 离开播放页要收回方向锁和 CSS 旋转，否则下一层页面还是横的
  cleanupOrientation()
  saveCurrentPlayProgress()
  releaseWakeLock()
  cleanupPlayer()
})

function goBackOrSearch() {
  if (videoTitle.value) {
    router.push(searchUrl(videoTitle.value))
  } else {
    router.back()
  }
}
</script>

<template>
  <div class="play-page">
    <div v-if="loading" class="full-state">
      <div class="stage-icon">
        <Icon :name="STAGE_ICONS[loadingStage]" :size="36" />
        <span class="halo" />
      </div>
      <div class="progress-dots">
        <span :class="{ on: true, big: loadingStage === 'searching' || loadingStage === 'fetching' }" />
        <span :class="{ on: loadingStage === 'preferring' || loadingStage === 'ready', big: loadingStage === 'preferring' }" />
        <span :class="{ on: loadingStage === 'ready', big: loadingStage === 'ready' }" />
      </div>
      <div class="progress-track">
        <div
          class="progress-fill"
          :style="{
            width:
              loadingStage === 'searching' || loadingStage === 'fetching'
                ? '33%'
                : loadingStage === 'preferring'
                ? '66%'
                : '100%',
          }"
        />
      </div>
      <p class="loading-msg">{{ loadingMessage }}</p>
    </div>

    <div v-else-if="error" class="full-state">
      <div class="error-box">
        <h2>哎呀，出现了一些问题</h2>
        <p>{{ error }}</p>
        <div class="error-actions">
          <button class="ui-btn primary" @click="goBackOrSearch">
            {{ videoTitle ? '返回搜索' : '返回上页' }}
          </button>
          <button class="ui-btn" @click="$router.go(0)">重新尝试</button>
        </div>
      </div>
    </div>

    <template v-else>
      <div class="title-row">
        <h1>
          {{ videoTitle || '影片标题' }}
          <span v-if="totalEpisodes > 1" class="ep-indicator">
            &gt; 第 {{ currentEpisodeIndex + 1 }} 集
          </span>
        </h1>
      </div>

      <div class="collapse-row">
        <button
          class="collapse-btn"
          :title="isSelectorCollapsed ? '显示选集面板' : '隐藏选集面板'"
          @click="isSelectorCollapsed = !isSelectorCollapsed"
        >
          <Icon name="arrow-right" :size="13" :class="{ rotated: isSelectorCollapsed }" />
          <span>{{ isSelectorCollapsed ? '显示' : '隐藏' }}</span>
          <i class="dot" :class="{ collapsed: isSelectorCollapsed }" />
        </button>
      </div>

      <div class="player-grid" :class="{ collapsed: isSelectorCollapsed }">
        <div ref="playerWrapRef" class="player-wrap">
          <div ref="artRef" class="art-container" />

          <div v-if="isVideoLoading" class="video-loading-mask">
            <div class="mask-inner">
              <div class="stage-icon">
                <Icon name="film" :size="36" />
                <span class="halo" />
              </div>
              <p class="loading-msg light">
                {{ videoLoadingStage === 'sourceChanging' ? '切换播放源...' : '视频加载中...' }}
              </p>
            </div>
          </div>
        </div>

        <div class="selector-wrap" :class="{ hidden: isSelectorCollapsed }">
          <EpisodeSelector
            :total-episodes="totalEpisodes"
            :episodes-titles="detail?.episodes_titles || []"
            :value="currentEpisodeIndex + 1"
            :current-source="currentSource"
            :current-id="currentId"
            :video-title="videoTitle"
            :available-sources="availableSources"
            :source-search-loading="sourceSearchLoading"
            :source-search-error="sourceSearchError"
            :precomputed-video-info="precomputedVideoInfo"
            @change="handleEpisodeChange"
            @source-change="handleSourceChange"
          />
        </div>
      </div>

      <div class="detail-grid">
        <div class="detail-poster">
          <div class="poster-box">
            <img
              v-if="videoCover"
              :src="processImageUrl(videoCover)"
              :alt="videoTitle"
              referrerpolicy="no-referrer"
            />
            <span v-else class="poster-empty">封面图片</span>
            <a
              v-if="videoDoubanId"
              class="douban-link"
              :href="`https://movie.douban.com/subject/${videoDoubanId}`"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="link" :size="14" />
            </a>
          </div>
        </div>

        <div class="detail-text">
          <h2 class="detail-title">
            {{ videoTitle || '影片标题' }}
            <button class="fav-btn" :class="{ faved: favorited }" @click.stop="handleToggleFavorite">
              <Icon :name="favorited ? 'star-filled' : 'star'" :size="24" />
            </button>
          </h2>
          <div class="meta-row">
            <span v-if="detail?.class" class="meta-class">{{ detail.class }}</span>
            <span v-if="detail?.year || videoYear">{{ detail?.year || videoYear }}</span>
            <span v-if="detail?.source_name" class="meta-source">{{ detail.source_name }}</span>
            <span v-if="detail?.type_name">{{ detail.type_name }}</span>
            <span v-if="detail?.remarks">{{ detail.remarks }}</span>
          </div>
          <div v-if="detail?.desc" class="desc">{{ detail.desc }}</div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped lang="scss">
@use './play' as *;
</style>
