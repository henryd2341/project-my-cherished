<script setup lang="ts">
import { setVolume, volume, type Volume } from './audio'
defineProps<{ channel: Volume; label: string }>()
</script>

<template>
  <div class="volume-fader">
    <input type="range" min="0" max="100" step="1" :aria-label="label" :aria-valuetext="volume[channel]+'%'"
      :value="volume[channel]" :style="{ '--fill': volume[channel]+'%' }"
      @input="setVolume(channel, ($event.target as HTMLInputElement).valueAsNumber)">
    <span aria-hidden="true">{{ volume[channel] }}<small>%</small></span>
  </div>
</template>
