<script setup lang="ts">
import { computed, onMounted, ref, watch, watchEffect } from 'vue'
import { useDocumentVisibility } from '@vueuse/core'
import { playEffect } from './audio'
import { openingStory } from '../content/opening'
import type { NewGame } from '../domain/state'

const props = defineProps<{ profile: Pick<NewGame, 'parentName' | 'parentRole' | 'daughterName'> }>()
const emit = defineEmits<{ finish: [] }>()
const story = openingStory(props.profile)
const index = ref(0), paused = ref(false)
const frame = computed(() => story[index.value]!)
const memory = computed(() => frame.value.shot < 8)
const last = computed(() => index.value === story.length - 1)
const picture = ref<'loading' | 'ready' | 'missing'>('loading')
const heading = ref<HTMLElement>()
const visibility = useDocumentVisibility()

function next() {
  if (last.value) emit('finish')
  else index.value++
}
function turnPage() { void playEffect('ui-page-turn.wav'); next() }
watch(() => frame.value.shot, shot => {
  picture.value = 'loading'
  const nextPlate = story.find(beat => beat.shot === shot + 1)
  if (nextPlate) new Image().src = nextPlate.src
}, { immediate: true, flush: 'sync' })
watchEffect(cleanup => {
  const { text } = frame.value
  if (paused.value || visibility.value !== 'visible' || picture.value === 'loading') return
  const timer = window.setTimeout(next, Math.max(3600, 1100 + Array.from(text).length * 190))
  cleanup(() => window.clearTimeout(timer))
})
onMounted(() => heading.value?.focus({ preventScroll: true }))
</script>

<template>
  <section class="opening-film" aria-labelledby="opening-heading" @keydown.right.prevent="turnPage"
    @keydown.space.self.prevent="paused = !paused">
    <header class="opening-mast">
      <span class="opening-seal">序章</span>
      <h1 id="opening-heading" ref="heading" tabindex="-1" @keydown.space.prevent="paused = !paused">{{ memory ? '河岸的相遇' : '皇家学院的第一天' }}</h1>
      <button class="opening-skip" @click="emit('finish')">跳过序章 <span aria-hidden="true">»</span></button>
    </header>
    <div class="opening-stage">
      <div class="opening-plate">
        <img v-if="picture !== 'missing'" :key="frame.shot" :src="frame.src" :alt="frame.title"
          @load="picture = 'ready'" @error="picture = 'missing'">
        <p v-else>插图未能载入 · {{ frame.title }}</p>
      </div>
      <div class="opening-page">
        <div class="opening-imprint">
          <span>光辉历 {{ memory ? '1583' : '1588' }}</span><i aria-hidden="true"></i>
          <span aria-label="插图进度">{{ String(frame.shot + 1).padStart(2, '0') }} / 19</span>
        </div>
        <p class="opening-caption" aria-live="polite" aria-atomic="true">{{ frame.text }}</p>
        <footer>
          <span class="opening-fleur" aria-hidden="true">❖</span>
          <button @click="paused = !paused">{{ paused ? '继续播放' : '暂停播放' }}</button>
          <button class="opening-next" data-sfx="manual" @click="turnPage">{{ last ? '进入第一月' : '下一段' }} <span aria-hidden="true">›</span></button>
        </footer>
      </div>
    </div>
  </section>
</template>

<style scoped>
.opening-film {
  --edge: #937651; --cream: #f6e7c9; --leaf: #d9b77f;
  height: 100dvh; min-height: 320px; display: flex; flex-direction: column;
  padding: clamp(8px, 2.2vh, 24px) clamp(12px, 4vw, 72px);
  background: radial-gradient(ellipse at 50% 33%, #44333d, #211923 78%); color: var(--cream);
}
.opening-mast,.opening-stage { width: min(100%, 1260px); margin-inline: auto }
.opening-mast { display: flex; align-items: center; gap: .9em; padding-bottom: clamp(6px, 1.2vh, 14px) }
.opening-seal { padding: 1px .55em; border: 1px solid var(--edge); color: var(--leaf); letter-spacing: .16em; font-size: .9rem }
.opening-mast h1 { margin: 0; font-size: clamp(18px, 2vw, 28px); font-weight: 400; letter-spacing: .09em }
.opening-mast h1:focus:not(:focus-visible) { outline: none }
.opening-film button { font-family: var(--serif); background: transparent; color: var(--cream); border: 1px solid transparent; border-radius: 0 }
.opening-film button:hover { color: #fff6e1; background: #51404b; border-color: var(--edge) }
.opening-skip { margin-left: auto }
.opening-skip span,.opening-next span { margin-left: .3em; color: var(--leaf) }
.opening-stage { min-height: 0; flex: 1; display: grid; grid-template-rows: minmax(0, 1fr) auto; gap: clamp(10px, 1.7vh, 20px) }
.opening-plate { min-height: 0; min-width: 0; display: flex; align-items: center; justify-content: center }
.opening-plate img { display: block; max-width: 100%; max-height: 100%; object-fit: contain;
  padding: 3px; border: 1px solid var(--edge); background: #211923; animation: ink-in .45s ease-out }
.opening-plate p { margin: 0; color: var(--leaf) }
.opening-page { width: min(100%, 980px); margin: auto; min-width: 0; padding: 0 clamp(2px, 1vw, 16px) }
.opening-imprint { display: flex; align-items: center; gap: .9em; color: var(--leaf); font-size: .88rem; letter-spacing: .1em }
.opening-imprint i { flex: 1; height: 1px; background: linear-gradient(90deg, var(--edge), #594650) }
.opening-caption { min-height: 4.8em; margin: .35em 0 .15em; white-space: pre-line; overflow-wrap: anywhere;
  font: clamp(18px, 1.55vw, 23px)/1.6 var(--serif) }
.opening-page footer { display: flex; align-items: center; gap: .5em }
.opening-fleur { color: var(--leaf); margin-right: auto; font-size: 1.2em }
.opening-film .opening-next { min-width: 7em; border: 1px solid var(--edge); background: #493641 }
.opening-film .opening-next:hover { background: #5e4751 }
@keyframes ink-in { from { opacity: .25 } to { opacity: 1 } }
@media (prefers-reduced-motion: reduce) { .opening-plate img { animation: none } }
@media (max-aspect-ratio: 1/1) {
  .opening-stage { align-content: center; grid-template-rows: auto auto; flex: 1; gap: 20px }
  .opening-plate { aspect-ratio: 16/9 }
  .opening-caption { min-height: 8em }
}
@media (orientation: landscape) and (max-height: 540px) {
  .opening-film { padding: 4px 12px 10px }
  .opening-mast { padding-bottom: 3px }
  .opening-stage { grid-template-columns: minmax(0, 1.65fr) minmax(230px, 1fr); grid-template-rows: 1fr; gap: 14px; align-items: center }
  .opening-plate { width: 100%; max-height: 100%; aspect-ratio: 16/9 }
  .opening-page { max-height: 100%; display: flex; flex-direction: column; padding: 0 }
  .opening-caption { min-height: 0; height: 9em; overflow: auto; margin-block: .45em; font-size: 17px; line-height: 1.5 }
}
</style>
