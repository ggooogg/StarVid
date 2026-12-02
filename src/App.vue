<script setup>
import { onMounted } from 'vue'
import AppLayout from './layouts/AppLayout.vue'
import SettingsDrawer from './components/SettingsDrawer.vue'
import ToastHost from './components/ui/ToastHost.vue'
import { loadRemoteSites } from './data/apiSites'

onMounted(() => {
  loadRemoteSites()
})
</script>

<template>
  <AppLayout>
    <router-view />
  </AppLayout>

  <SettingsDrawer />
  <ToastHost />
</template>