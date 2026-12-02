import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export const useFavoritesStore = defineStore('favorites', () => {
  const items = ref(JSON.parse(localStorage.getItem('starvid_favorites') || '[]'))

  watch(
    items,
    (v) => localStorage.setItem('starvid_favorites', JSON.stringify(v)),
    { deep: true }
  )

  function isFav(id) {
    return items.value.some((f) => f.id === id)
  }

  function toggle(fav) {
    const idx = items.value.findIndex((f) => f.id === fav.id)
    if (idx >= 0) {
      items.value.splice(idx, 1)
    } else {
      items.value.unshift({ ...fav, save_time: Date.now() })
    }
    return !items.value.some((f) => f.id === fav.id)
  }

  function clearAll() {
    items.value = []
  }

  return { items, isFav, toggle, clearAll }
})
