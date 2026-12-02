import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getAllPlayRecords, deletePlayRecord } from '../lib/playRecords'

export const useHistoryStore = defineStore('history', () => {
  const records = ref([])

  // 记录键为 `source+id`，拆开后拼进卡片数据
  function refresh() {
    const all = getAllPlayRecords() || {}
    records.value = Object.entries(all)
      .map(([key, rec]) => {
        const idx = key.indexOf('+')
        const source = idx >= 0 ? key.slice(0, idx) : key
        const id = idx >= 0 ? key.slice(idx + 1) : ''
        return { key, source, id, ...rec }
      })
      .sort((a, b) => (b.save_time || 0) - (a.save_time || 0))
  }

  function remove(source, id) {
    deletePlayRecord(source, id)
    refresh()
  }

  function clearAll() {
    records.value.forEach((r) => deletePlayRecord(r.source, r.id))
    records.value = []
  }

  return { records, refresh, remove, clearAll }
})
