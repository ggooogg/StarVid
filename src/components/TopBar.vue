<script setup>
import { computed } from 'vue'
import Icon from './ui/Icon.vue'
import { useUiStore } from '../stores/ui'
import { useSettingsStore } from '../stores/settings'

const ui = useUiStore()
const settings = useSettingsStore()
const isDark = computed(() => settings.theme === 'dark')
</script>

<template>
  <header class="top-bar">
    <div class="top-title mobile-only gradient-text">StarVid</div>

    <div class="top-actions">
      <button
        class="ui-btn icon"
        :aria-label="isDark ? '切换到白天模式' : '切换到夜间模式'"
        @click="settings.toggleTheme()"
      >
        <Icon :name="isDark ? 'sunny' : 'moon'" :size="20" />
      </button>
      <button class="ui-btn icon" aria-label="设置" @click="ui.openSettings()">
        <Icon name="setting" :size="20" />
      </button>
    </div>
  </header>
</template>

<style scoped lang="scss">
.top-bar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 56px;
  padding: 0 16px;
  background: var(--bg-sidebar);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border);
}

.top-title {
  font-size: 18px;
  font-weight: 800;
}

.top-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.mobile-only {
  display: none;
}

@media (max-width: 767px) {
  .mobile-only {
    display: block;
  }
}
</style>