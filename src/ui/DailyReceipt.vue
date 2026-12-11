<script setup lang="ts">
import { computed } from 'vue'
import NarrationBlock from './NarrationBlock.vue'
const props = defineProps<{ place: string; text: string }>()
const lines = computed(() => props.text.split('\n'))
</script>
<template>
  <div class="daily-receipt">
    <p class="eyebrow">{{ place }}</p>
    <NarrationBlock :text="lines[0]!" />
    <div class="daily-changes" role="status" aria-label="行动结果"><p v-for="(line,i) in lines.slice(1)" :key="i">{{ line }}</p></div>
    <slot />
  </div>
</template>
