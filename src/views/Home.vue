<script setup>
import { ref, computed, onMounted } from 'vue'
import Icon from '../components/ui/Icon.vue'
import ScrollableRow from '../components/ScrollableRow.vue'
import VideoCard from '../components/VideoCard.vue'
import HistoryList from '../components/HistoryList.vue'
import { getDoubanCategories } from '../lib/douban'
import { loadShortShelves } from '../lib/shortDrama'
import { useSettingsStore } from '../stores/settings'

const settings = useSettingsStore()
const loading = ref(true)

const shortShelves = ref([])
const shortLoading = ref(true)
let shortSeq = 0

async function loadShort() {
  const seq = ++shortSeq
  shortLoading.value = true
  try {
    const shelves = await loadShortShelves()
    if (seq !== shortSeq) return
    shortShelves.value = shelves
  } catch (err) {
    if (seq !== shortSeq) return
    console.error('获取短剧片单失败:', err)
    shortShelves.value = []
  } finally {
    if (seq === shortSeq) shortLoading.value = false
  }
}

const hotMovies = ref([])
const hotTv = ref([])
const hotVariety = ref([])

let requestSeq = 0

async function fetchSection(kind, category, type) {
  const res = await getDoubanCategories({ kind, category, type, pageLimit: 20, pageStart: 0 })
  return res.code === 200 ? res.list : []
}

onMounted(async () => {
  loadShort()

  if (!settings.doubanHot) {
    loading.value = false
    return
  }
  const seq = ++requestSeq
  loading.value = true
  try {
    const [m, tv, v] = await Promise.all([
      fetchSection('movie', '热门', '全部'),
      fetchSection('tv', 'tv', 'tv'),
      fetchSection('tv', 'show', 'show'),
    ])
    if (seq !== requestSeq) return
    hotMovies.value = m
    hotTv.value = tv
    hotVariety.value = v
  } catch (err) {
    console.error('获取首页推荐数据失败:', err)
  } finally {
    if (seq === requestSeq) loading.value = false
  }
})

const sections = computed(() => [
  { title: '热门电影', more: '/douban?type=movie', data: hotMovies.value },
  { title: '热门剧集', more: '/douban?type=tv', data: hotTv.value },
  { title: '热门综艺', more: '/douban?type=show', data: hotVariety.value },
])
</script>

<template>
  <div class="home">
    <div class="home-body">
      <HistoryList variant="row" />

      <template v-if="settings.doubanHot">
        <section v-for="s in sections" :key="s.title" class="row-section">
          <div class="section-head">
            <h2>{{ s.title }}</h2>
            <router-link :to="s.more" class="more">
              查看更多 <Icon name="arrow-right" :size="14" />
            </router-link>
          </div>
          <ScrollableRow>
            <template v-if="loading">
              <div v-for="n in 8" :key="n" class="skeleton-card">
                <div class="skeleton-poster" />
                <div class="skeleton-line" />
              </div>
            </template>
            <template v-else>
              <VideoCard
                v-for="item in s.data"
                :key="item.id"
                :id="item.id"
                :title="item.title"
                :poster="item.poster"
                :rate="item.rate"
                :year="item.year"
                :type="item.type"
                from="douban"
              />
            </template>
          </ScrollableRow>
        </section>
      </template>

      <section class="short-block">
        <template v-if="shortLoading">
          <ScrollableRow>
            <div v-for="n in 8" :key="`short-sk-${n}`" class="skeleton-card">
              <div class="skeleton-poster" />
              <div class="skeleton-line" />
            </div>
          </ScrollableRow>
        </template>
        <p v-else-if="!shortShelves.length" class="short-empty">
          短剧片单暂时没拉到，可能是采集站繁忙；稍后刷新重试。
        </p>
        <template v-else>
          <section v-for="s in shortShelves" :key="s.key" class="row-section short-row">
            <div class="section-head">
              <h2>{{ s.title }}</h2>
              <span class="short-note">{{ s.note }}</span>
            </div>
            <ScrollableRow>
              <VideoCard
                v-for="item in s.items"
                :key="item.key"
                :id="item.id"
                :title="item.title"
                :poster="item.poster"
                :rate="item.rate"
                :year="item.year"
                :source="item.source"
                :source_name="item.source_name"
                :episodes="item.episodes"
                from="short"
              />
            </ScrollableRow>
          </section>
        </template>
      </section>
    </div>
  </div>
</template>

<style scoped lang="scss">
.home {
  padding: 16px 0 24px;
}

.home-body {
  max-width: 95%;
  margin: 0 auto;
}

.row-section {
  margin-bottom: 32px;
}

.more {
  display: flex;
  align-items: center;
  font-size: 13px;
  color: var(--text-secondary);

  &:hover {
    color: var(--text);
  }
}

.short-block {
  margin-bottom: 8px;
}

.short-note {
  font-size: 12px;
  color: var(--text-secondary);
}

.short-row {
  margin-bottom: 24px;
}

.short-empty {
  margin: 0 16px 24px;
  font-size: 13px;
  color: var(--text-secondary);
}
</style>