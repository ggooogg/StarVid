<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import Icon from './ui/Icon.vue'

const props = defineProps({
  scrollDistance: { type: Number, default: 1000 },
})

const containerRef = ref(null)
const showLeft = ref(false)
const showRight = ref(false)
const hovered = ref(false)

function check() {
  const el = containerRef.value
  if (!el) return
  const threshold = 1
  showRight.value = el.scrollWidth - (el.scrollLeft + el.clientWidth) > threshold
  showLeft.value = el.scrollLeft > threshold
}

function scrollBy(dir) {
  containerRef.value?.scrollBy({ left: dir * props.scrollDistance, behavior: 'smooth' })
}

let ro
onMounted(() => {
  check()
  window.addEventListener('resize', check)
  if (containerRef.value) {
    ro = new ResizeObserver(() => check())
    ro.observe(containerRef.value)
  }
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', check)
  ro?.disconnect()
})
</script>

<template>
  <div
    class="scroll-row"
    @mouseenter="hovered = true; check()"
    @mouseleave="hovered = false"
  >
    <div ref="containerRef" class="scroll-track scrollbar-hide" @scroll="check()">
      <slot />
    </div>

    <button
      v-if="showLeft"
      class="scroll-arrow left"
      :class="{ shown: hovered }"
      @click="scrollBy(-1)"
    >
      <Icon name="arrow-left" :size="24" />
    </button>
    <button
      v-if="showRight"
      class="scroll-arrow right"
      :class="{ shown: hovered }"
      @click="scrollBy(1)"
    >
      <Icon name="arrow-right" :size="24" />
    </button>
  </div>
</template>

<style scoped lang="scss">
.scroll-row {
  position: relative;
}

.scroll-track {
  display: flex;
  gap: 24px;
  overflow-x: auto;
  overflow-y: visible;
  padding: 4px 16px 52px;
  scroll-behavior: smooth;
}

.scroll-arrow {
  display: none;
  position: absolute;
  top: 0;
  bottom: 52px;
  width: 64px;
  align-items: center;
  justify-content: center;
  border: none;
  background: none;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.2s ease;
  color: var(--text-secondary);

  &.shown {
    opacity: 1;
  }

  &:hover {
    color: var(--text);
  }

  &.left {
    left: 0;
    background: linear-gradient(to right, var(--bg) 30%, transparent);
  }

  &.right {
    right: 0;
    background: linear-gradient(to left, var(--bg) 30%, transparent);
  }
}

@media (min-width: 768px) {
  .scroll-arrow {
    display: flex;
  }
}
</style>
