<script setup lang="ts">
defineProps<{ text: string }>()
</script>
<template>
  <div class="narration-copy"><b>旁白</b><p>{{ text }}</p></div>
</template>
<style scoped>
.narration-copy{padding:6px 16px 12px;color:#f1dfbb;font-size:clamp(16px,1.25vw,19px);line-height:1.6}
.narration-copy b{display:flex;align-items:center;justify-content:center;gap:1em;margin-bottom:3px;color:var(--gold);font-size:.92rem;letter-spacing:.15em}
.narration-copy b::before, .narration-copy b::after{content:'';height:1px;flex:0 1 23%;background:#937859}
.narration-copy p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
@media(max-height:540px){.narration-copy{padding:3px 8px}}
</style>
