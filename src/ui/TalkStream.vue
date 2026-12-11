<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { portrait } from './art'
import { talkRows, type Partner, type TalkMessage } from './talk-flow'
import NarrationBlock from './NarrationBlock.vue'
import QueryTrace from './QueryTrace.vue'
import sprig from './assets/frames/portrait-sprig.svg?no-inline'

const props = defineProps<{ messages: readonly TalkMessage[]; ai: boolean; player: 'parent'|'daughter'; partners: readonly Partner[]; parentAvatar: string; opening: string; partial?: string; raw: boolean }>()
const rows = computed(() => talkRows(props.partial
  ? [...props.messages, {id:'partial',speakerId:'narrator',speakerName:'旁白',text:props.partial}]
  : props.messages, props.partners, props.ai))
const scroller = ref<HTMLElement>()
let follow = true
function track() {
  const el = scroller.value!
  follow = el.scrollHeight - el.clientHeight - el.scrollTop < 24
}
function latest() { if (props.ai && follow && scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight }
onMounted(latest)
useResizeObserver(scroller, latest)
watch(() => props.messages.length, (now, old) => {
  if (!props.ai && now > old && scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
  else latest()
}, {flush:'post'})
watch(() => props.partial, latest, {flush:'post'})
</script>
<template>
  <div ref="scroller" class="reader" tabindex="0" role="region" :aria-label="raw ? '对话原文' : '对话流'" @scroll="track">
    <ol v-if="raw" class="raw-log" aria-label="完整原文">
      <li v-for="m in messages" :key="m.id"><strong>{{ m.speakerName }}</strong><p>{{ m.text }}</p><QueryTrace v-if="m.toolTrace" :trace="m.toolTrace" /></li>
      <li v-if="!messages.length">还没有已保存的消息。</li>
    </ol>
    <ol v-else class="transcript story" aria-label="完整对话">
      <li v-if="!rows.length" class="narration"><NarrationBlock :text="opening" /></li>
      <li v-for="row in rows" :key="row.key" :class="row.speaker==='narrator' ? 'narration' : ['utterance',row.speaker,{player:row.speaker===player}]" :aria-label="partial && row===rows.at(-1) ? '生成中的未保存回复' : undefined">
        <template v-if="row.speaker==='narrator'"><NarrationBlock :text="row.lines.join(' ')" /></template>
        <template v-else>
          <div class="bust" aria-hidden="true"><img :src="row.speaker==='parent' ? parentAvatar : portrait(row.speaker)" alt="">
            <svg viewBox="0 0 96 96" focusable="false"><use v-for="angle in [0,90,180,270]" :key="angle" :href="sprig+'#sprig'" :transform="'rotate('+angle+' 48 48)'" /></svg>
          </div>
          <div class="speech"><strong class="plaque" :title="row.name"><span>{{ ['jocelyn','hudson','berenice'].includes(row.speaker) ? row.name.split('·')[0] : row.name }}</span></strong><p>{{ row.lines.join('\n') }}</p></div>
        </template>
        <QueryTrace v-for="(trace,i) in row.traces" :key="i" :trace="trace" />
      </li>
    </ol>
  </div>
</template>
<style scoped>
.reader{overflow:auto;overscroll-behavior:contain;max-height:min(49dvh,490px);min-height:min(23dvh,175px);padding:2px 5px 3px 2px;font-family:var(--serif)}
.story,.raw-log{list-style:none;padding:0;margin:0}.story>li+li{margin-top:6px}
.story p,.raw-log p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.utterance{--voice:#e7b370;--petal:#e4bf77;display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:0 14px;padding:9px 12px;background:#33263b;border:1px solid #987b57;color:var(--ivory)}
.utterance.player{grid-template-columns:minmax(0,1fr) auto}.player .bust{grid-column:2;grid-row:1}.player .speech{grid-column:1;grid-row:1}.player .plaque{align-self:flex-end}
.daughter{--voice:#f198da;--petal:#f5a7ca}.jocelyn{--voice:#ffc563}.hudson{--voice:#94c7e8;--petal:#accddb}.berenice{--voice:#a7d4aa;--petal:#c7d6a0}.parent{--voice:#d4b3f0;--petal:#d1b5dd}
.bust{width:clamp(62px,8vw,93px);aspect-ratio:1;position:relative;color:var(--petal)}.bust img{position:absolute;inset:4%;width:92%;height:92%;object-fit:cover;border:3px double #d6b376}.bust svg{position:absolute;inset:0;width:100%;height:100%}
.speech{min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:5px;font-size:clamp(16px,1.5vw,22px);line-height:1.5}
.plaque{max-width:100%;border:solid transparent;border-width:6px 13px;border-image:url('./assets/frames/speaker-plaque.svg') 10 15 fill / 8px 13px stretch;padding:0 5px;font-weight:500;line-height:1.12}.plaque span{display:block;overflow-wrap:anywhere}.plaque span::first-letter{font-size:1.4em;color:var(--voice)}
.utterance :deep(.query-trace){grid-column:1/-1}.raw-log{padding:0 12px}.raw-log>li{padding:8px 0;border-bottom:1px solid #705a61}.raw-log strong{color:var(--gold)}
@media(max-height:540px){.reader{max-height:40dvh;min-height:70px}.utterance{padding:4px 8px;gap:0 8px}.bust{width:52px}.speech{font-size:15px;gap:2px}.plaque{font-size:.88rem}}
</style>
