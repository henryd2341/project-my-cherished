<script setup lang="ts">
import { inject } from 'vue'
import { openGuideKey, useGuidePreferences, type GuidePage } from './guide'
const props = defineProps<{ page?: GuidePage }>()
const show = inject(openGuideKey, null)
const { shortcut } = useGuidePreferences()
function open(event: MouseEvent) {
  const active = document.activeElement
  show?.(props.page ?? 'index', active instanceof HTMLElement && active.matches('input,textarea,[contenteditable=true]') ? active : event.currentTarget as HTMLElement)
}
</script>
<template>
  <button v-if="show" type="button" class="guide-button" aria-label="玩法指南" aria-haspopup="dialog"
    :title="shortcut ? '玩法指南 · ' + shortcut : '玩法指南'" @mousedown.prevent @click="open"><span aria-hidden="true">?</span><span class="guide-label">玩法指南</span></button>
</template>
