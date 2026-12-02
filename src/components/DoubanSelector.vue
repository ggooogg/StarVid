<script setup>
import { computed } from 'vue'
import CapsuleSwitch from './CapsuleSwitch.vue'
import MultiLevelFilter from './MultiLevelFilter.vue'

const props = defineProps({
  type: { type: String, required: true },
  primarySelection: { type: String, default: '' },
  secondarySelection: { type: String, default: '' },
})
const emit = defineEmits(['primary-change', 'secondary-change', 'multi-level-change'])

const moviePrimary = [
  { label: '全部', value: '全部' },
  { label: '热门电影', value: '热门' },
  { label: '最新电影', value: '最新' },
  { label: '豆瓣高分', value: '豆瓣高分' },
  { label: '冷门佳片', value: '冷门佳片' },
]
const movieSecondary = [
  { label: '全部', value: '全部' },
  { label: '华语', value: '华语' },
  { label: '欧美', value: '欧美' },
  { label: '韩国', value: '韩国' },
  { label: '日本', value: '日本' },
]
const tvPrimary = [
  { label: '全部', value: '全部' },
  { label: '最近热门', value: '最近热门' },
]
const tvSecondary = [
  { label: '全部', value: 'tv' },
  { label: '国产', value: 'tv_domestic' },
  { label: '欧美', value: 'tv_american' },
  { label: '日本', value: 'tv_japanese' },
  { label: '韩国', value: 'tv_korean' },
  { label: '动漫', value: 'tv_animation' },
  { label: '纪录片', value: 'tv_documentary' },
]
const animePrimary = [
  { label: '番剧', value: '番剧' },
  { label: '剧场版', value: '剧场版' },
]
const showPrimary = [
  { label: '全部', value: '全部' },
  { label: '最近热门', value: '最近热门' },
]
const showSecondary = [
  { label: '全部', value: 'show' },
  { label: '国内', value: 'show_domestic' },
  { label: '国外', value: 'show_foreign' },
]

const primaryOptions = computed(() => {
  if (props.type === 'movie') return moviePrimary
  if (props.type === 'tv') return tvPrimary
  if (props.type === 'anime') return animePrimary
  if (props.type === 'show') return showPrimary
  return []
})

const secondaryOptions = computed(() => {
  if (props.type === 'movie') return movieSecondary
  if (props.type === 'tv') return tvSecondary
  if (props.type === 'show') return showSecondary
  return []
})

const showSecondaryCapsule = computed(() => {
  if (props.type === 'movie') return props.primarySelection !== '全部'
  if (props.type === 'tv' || props.type === 'show')
    return props.primarySelection === '最近热门'
  return false
})

const showMultiLevel = computed(() => {
  if (props.type === 'anime') return true
  return props.primarySelection === '全部'
})

const multiLevelContentType = computed(() => {
  if (props.type === 'anime')
    return props.primarySelection === '剧场版' ? 'anime-movie' : 'anime-tv'
  return props.type
})

const secondaryLabel = computed(() =>
  props.type === 'movie' ? '地区' : '类型'
)
</script>

<template>
  <div class="douban-selector">
    <div class="selector-row">
      <span class="selector-label">分类</span>
      <div class="selector-scroll">
        <CapsuleSwitch
          :key="`primary-${type}`"
          :options="primaryOptions"
          :model-value="primarySelection"
          @update:model-value="(v) => emit('primary-change', v)"
        />
      </div>
    </div>

    <div v-if="showSecondaryCapsule" class="selector-row">
      <span class="selector-label">{{ secondaryLabel }}</span>
      <div class="selector-scroll">
        <CapsuleSwitch
          :key="`secondary-${type}-${primarySelection}`"
          :options="secondaryOptions"
          :model-value="secondarySelection"
          @update:model-value="(v) => emit('secondary-change', v)"
        />
      </div>
    </div>

    <div v-if="showMultiLevel" class="selector-row">
      <span class="selector-label">筛选</span>
      <div class="selector-scroll">
        <MultiLevelFilter
          :key="`ml-${type}-${primarySelection}`"
          :content-type="multiLevelContentType"
          @change="(v) => emit('multi-level-change', v)"
        />
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.douban-selector {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.selector-row {
  display: flex;
  align-items: center;
  gap: 10px;

  @media (max-width: 639px) {
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }
}

.selector-label {
  flex-shrink: 0;
  min-width: 48px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-secondary);
}

.selector-scroll {
  overflow-x: auto;
  max-width: 100%;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}
</style>
