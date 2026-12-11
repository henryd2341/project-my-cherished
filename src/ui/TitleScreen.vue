<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import AiSettings from './AiSettings.vue'
import AudioSettings from './AudioSettings.vue'
import ShortcutSettings from './ShortcutSettings.vue'
import Panel from './Panel.vue'
import SavePanel from './SavePanel.vue'
import { icon } from './art'

const emit = defineEmits<{ newGame: []; continue: [] }>()
const first = ref<HTMLButtonElement>()
onMounted(() => first.value?.focus({ preventScroll:true }))
function step(event: KeyboardEvent, direction: number) {
  const buttons = Array.from((event.currentTarget as HTMLElement).querySelectorAll('button'))
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
  buttons[(index + direction + buttons.length) % buttons.length]?.focus()
}
</script>

<template>
  <main class="title-screen">
    <div class="title-spread">
      <header class="title-lettering"><h1>我珍爱的你</h1><p lang="en">My Cherished</p></header>
      <nav class="title-menu" aria-label="主菜单" @keydown.down.prevent="step($event, 1)" @keydown.up.prevent="step($event, -1)">
        <button ref="first" @click="emit('newGame')"><img :src="icon('goodness')" alt="">开始新游戏</button>
        <Panel title="继续游戏" heading="存档与备份" glyph="history" variant="savebox" description="选择本地进度、读取检查点或导入备份。">
          <SavePanel picking @entered="emit('continue')" />
        </Panel>
        <Panel title="设置" glyph="settings" variant="preferences" description="管理本机的模型连接和游戏音量。">
          <TabsRoot v-slot="{ modelValue }" :default-value="'模型与连接设置' as string" :unmount-on-hide="false" class="settings-tabs">
            <TabsList class="settings-tablist" aria-label="设置分类"><TabsTrigger value="模型与连接设置">模型与连接设置</TabsTrigger><TabsTrigger value="系统设置">系统设置</TabsTrigger></TabsList>
            <TabsContent value="模型与连接设置" class="desk-paper"><AiSettings /></TabsContent>
            <TabsContent value="系统设置" class="desk-paper"><template v-if="modelValue === '系统设置'"><AudioSettings /><ShortcutSettings /></template></TabsContent>
          </TabsRoot>
        </Panel>
      </nav>
    </div>
  </main>
</template>

<style>
.title-screen {min-height:100dvh; display:grid; place-items:center; background:#251322; color:#ffe4af}
.title-spread {position:relative; width:min(100%,177.778dvh); aspect-ratio:16/9; container-type:inline-size;
  background:url('./assets/backgrounds/title-album.webp') center/100% 100% no-repeat}
.title-lettering {position:absolute; top:16%; left:4.7%; width:37%; text-align:center}
.title-lettering h1 {font:400 6.65cqw/1.12 var(--serif); white-space:nowrap; margin:0; color:#ffdf98; text-shadow:0 2px #844735}
.title-lettering p {display:flex; align-items:center; justify-content:center; gap:.7em; margin:.28em .65em 0; font:400 2.15cqw/1.2 var(--serif); letter-spacing:.15em}
.title-lettering p::before,.title-lettering p::after {content:""; flex:1; height:1px; background:#cda253}
.title-menu {position:absolute; left:8.1%; top:46.4%; width:30.4%; height:38%; display:grid; grid-template-rows:repeat(3,1fr); gap:8%}
.title-menu button {position:relative; isolation:isolate; width:100%; min-height:0; padding:0 .3em 0 1.9em; color:#ffedc0; background:transparent; border:0;
  font:400 3.05cqw/1.1 var(--serif); white-space:nowrap}
.title-menu button:hover:not(:disabled) {background:transparent}
.title-menu button::after {content:""; position:absolute; z-index:-1; inset:0; background:var(--plate,#531b3bb5); border:8px solid transparent;
  border-image:url('./assets/frames/title-plaque.svg') 10 stretch; clip-path:polygon(6px 0,calc(100% - 6px) 0,100% 6px,100% calc(100% - 6px),calc(100% - 6px) 100%,6px 100%,0 calc(100% - 6px),0 6px)}
.title-menu button img {position:absolute; left:5.5%; top:50%; transform:translateY(-50%); width:1.42em; height:1.42em; object-fit:contain; image-rendering:pixelated}
.title-menu button:hover,.title-menu:not(:has(button:hover)) button:focus {--plate:#2b3769}
.title-menu button:focus-visible {outline-color:transparent}
.title-menu:has(button:hover) button:focus-visible:not(:hover) {outline:2px solid #ffe7ad; outline-offset:2px}
@media (forced-colors:active) {.title-menu button:focus-visible {outline:3px solid Highlight}}
.title-menu button:hover::before,.title-menu:not(:has(button:hover)) button:focus::before {content:""; position:absolute; right:calc(100% + .25em); top:50%; transform:translateY(-50%);
  width:.58em; height:.62em; clip-path:polygon(0 0,100% 50%,0 100%,21% 50%); background:#ffd583}
@media (orientation:landscape) and (max-height:520px) {
  .title-menu {top:45%; height:max(39%,148px); gap:5%}
}
@media (max-aspect-ratio:1/1) {
  .title-spread {width:100%; min-height:100dvh; aspect-ratio:auto; display:grid; align-content:end; gap:5dvh; padding:0 12% max(6dvh,24px);
    background:#43152e; box-shadow:inset 0 0 0 4px #72404d,inset 0 0 0 6px #c89960}
  .title-spread::before {content:""; position:absolute; inset:0 0 52%; background:url('./assets/backgrounds/title-album.webp') right 47%/190% auto no-repeat; border-bottom:3px double #d3a367}
  .title-lettering,.title-menu {position:relative; inset:auto; width:100%}
  .title-lettering h1 {font-size:12.5cqw}.title-lettering p {font-size:4cqw}
  .title-menu {height:auto; gap:10px}.title-menu button {min-height:44px; font-size:clamp(20px,5.7cqw,32px); padding-block:.28em}
}
</style>
