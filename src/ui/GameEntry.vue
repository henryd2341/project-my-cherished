<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { mountAudio, setSceneMusic } from './audio'
import App from './App.vue'
import TitleScreen from './TitleScreen.vue'

// Only a refresh of an active game resumes it. A fresh visit opens the album.
const screen = ref<'title' | 'new' | 'game'>(history.state?.playing ? 'game' : 'title')
let releaseAudio: (() => void) | undefined
onMounted(() => { releaseAudio = mountAudio() })
onUnmounted(() => releaseAudio?.())
function go(to: typeof screen.value) {
  history.replaceState({ ...history.state, playing: to === 'game' }, '')
  if (to === 'title') setSceneMusic('theme-title.ogg')
  screen.value = to
}
</script>

<template>
  <TitleScreen v-if="screen === 'title'" @new-game="go('new')" @continue="go('game')" />
  <App v-else :new-game="screen === 'new'" @playing="go('game')" @title="go('title')" />
</template>
