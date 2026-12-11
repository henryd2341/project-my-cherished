<script setup lang="ts">
import type { CompleteMessage } from '../domain/interaction'
import type { DeepReadonly } from 'vue'
import QueryTrace from './QueryTrace.vue'
defineProps<{ messages: DeepReadonly<CompleteMessage[]> }>()
</script>
<template>
  <ol class="transcript" aria-label="完整对话">
    <li v-for="message in messages" :key="message.id" :class="{ narration: message.speakerId === 'narrator', player: message.role === 'user' }">
      <strong>{{ message.speakerName }}</strong><p>{{ message.text }}</p>
      <QueryTrace v-if="message.toolTrace" :trace="message.toolTrace" />
    </li>
  </ol>
</template>
<style scoped>
.transcript{list-style:none;padding:0}.transcript li{padding:14px 16px;margin:12px 0;background:#f0eee5;border-radius:6px}.transcript li.player{border-left:3px solid var(--accent);background:#e8ede4}.transcript li.narration{background:transparent;padding:8px 0;color:#59665b}.transcript strong{font-size:.875rem}.transcript p{margin:6px 0 0;white-space:pre-line;overflow-wrap:anywhere}
</style>
