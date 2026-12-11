<script setup lang="ts">
import RequestUsage from './RequestUsage.vue'
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { useGameStore } from '../application/store'
import { sendDialogue, fixedFallback, saveGuide, type QueryProgress } from '../application/dialogue'
import QueryTrace from './QueryTrace.vue'
import { stopRequests } from '../ai/requestLifetime'
import { abandonInteraction } from '../application/interaction'
import { isWorkActivity } from '../content/work'
import { hasDialogueReply, maxToolCalls } from '../domain/interaction'
import MemoryPanel from './MemoryPanel.vue'
import { icon } from './art'

const props = defineProps<{ landscape: boolean }>()
const optionsOpen = ref(false)
const store = useGameStore(), draft = computed(() => store.draft!), run = computed(() => store.run!)
const input = ref(''), partial = ref(''), busy = ref(false), error = ref(''), notice = ref(''), replacing = ref(false), abandoning = ref(false)
const guide = ref(run.value.narrationPreferences.customGuide), editingGuide = ref(false)
const progress = shallowRef<QueryProgress>()
const awaiting = computed(() => draft.value.messages.at(-1)?.role === 'user')
const noun = computed(() => draft.value.event ? '事件' : isWorkActivity(draft.value.activityId) ? '工作' : draft.value.exploration ? '探索' : '交流')
const command = () => ({ runId: run.value.runId, expectedRevision: run.value.revision, commandId: crypto.randomUUID() })
function stop() { stopRequests(run.value.runId); partial.value = ''; notice.value = '已停止。完整对话仍保留；请手动重试。' }
async function act(operation: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true; error.value = ''; notice.value = ''
  try { await operation() } catch (failure) { error.value = failure instanceof Error ? failure.message : '操作未完成，请重新读取。' }
  finally { await store.refresh().catch(failure => { error.value = failure instanceof Error ? failure.message : '重新读取失败。' }); busy.value = false }
}
async function send(retry = false) {
  if (!props.landscape) return
  const value = retry ? null : input.value
  await act(async () => {
    await sendDialogue(command(), draft.value.id, value, () => props.landscape, text => { partial.value = text }, undefined, () => store.refresh(), 'reply', value => { progress.value = value })
    input.value = ''; notice.value = '完整回复已保存。'
  })
}
async function regenerate() {
  await act(async () => {
    await sendDialogue(command(), draft.value.id, null, () => props.landscape, text => { partial.value = text }, undefined, () => store.refresh(), 'regenerate', value => { progress.value = value })
    notice.value = '新回复已保存。'
  })
}
async function settle() {
  await act(() => sendDialogue(command(), draft.value.id, null, () => props.landscape, text => { partial.value = text }, undefined, () => store.refresh(), 'settle', value => { progress.value = value }))
}
function replace() { return act(() => store.applyCommand(() => fixedFallback(command(), draft.value.id, () => props.landscape))) }
function abandon() { return act(() => store.applyCommand(() => abandonInteraction(command(), draft.value.id, () => props.landscape))) }
function editGuide() { stop(); editingGuide.value = true }
async function updateGuide() {
  await act(async () => { await store.applyCommand(() => saveGuide(command(), draft.value.id, guide.value)); editingGuide.value = false; notice.value = '附加指示已保存，下次手动请求使用新值。' })
}
onUnmounted(() => { stopRequests(undefined, false) })
</script>

<template>
  <section aria-label="AI 对话" class="ai-dialogue">
    <slot name="flow" :partial="partial" />
    <p v-if="awaiting && !busy" role="status">上一条输入尚无完整回复。可手动重试；不会自动续接或再次预占行动点。</p>
    <template v-if="progress"><p role="status">{{ progress.status }}</p><QueryTrace :trace="progress" /></template>
    <form class="composer" @submit.prevent="send()">
      <svg class="quill" viewBox="0 0 32 36" aria-hidden="true"><path fill="#dcb779" d="M30 2C19 2 10 8 8 21l5-2 6-7-1 4C25 12 29 7 30 2Z"/><path fill="none" stroke="#fff0c8" stroke-width="1.5" d="M4 30Q12 16 26 6"/><path fill="#6b5268" stroke="#dcb779" d="M3 28h8l2 5H1z"/></svg>
      <label><span class="sr-only">你的话</span><textarea v-model="input" :placeholder="'以'+(draft.playerRole==='parent'?run.profile.parentName:run.profile.daughterName)+'的身份回复…'" rows="1" maxlength="8000" :disabled="busy || awaiting || !landscape" /></label>
      <button v-if="busy" type="button" class="primary" @click="stop">停止生成</button>
      <button v-else-if="awaiting" type="button" class="primary" :disabled="!landscape || editingGuide" @click="send(true)">重试上一条输入</button>
      <button v-else type="submit" class="primary" :disabled="!input.trim() || !landscape || editingGuide">发送</button>
    </form>
    <div class="reply-actions"><slot name="reader-action" />
    <button :disabled="busy || !landscape" @click="replacing = true">转固定经过</button>
    <button aria-label="结束对话，生成结算预览" :disabled="busy || !landscape || editingGuide || !hasDialogueReply(draft.messages)" @click="settle"><img :src="icon('history')" alt="">结算预览</button>
    <button class="more" :aria-expanded="optionsOpen" :aria-controls="'options-'+draft.id" :disabled="editingGuide || abandoning" @click="optionsOpen=!optionsOpen">更多对话选项</button>
    </div>
    <RequestUsage />
    <div class="reply-feedback"><small class="cost">发送与结算可能收费 · 每次操作最多 {{ maxToolCalls + 1 }} 次模型请求</small><p v-if="notice" role="status">{{ notice }}</p></div>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <div v-if="replacing">
      <p>确认后删除本次 AI 对话、候选及其激活状态，同一活动从固定文本起点重新开始；仍预览后确认，不叠加 AI 奖励。</p>
      <button :disabled="busy || !landscape" @click="replace">确认替换为固定经过</button><button :disabled="busy" @click="replacing = false">继续 AI 对话</button>
    </div>
    <div v-show="optionsOpen" :id="'options-'+draft.id" class="talk-options">
    <p class="muted">你的身份是{{ draft.playerRole === 'parent' ? '家长' : '女儿' }}，由你决定行动和承诺。一次操作最多调用 {{ maxToolCalls }} 次工具；同一批结果一起交回模型，用完后只再请求一次最终回复。每次模型请求上限为 2048 输出 tokens、256 KiB 输入。</p>
    <MemoryPanel :landscape="landscape" :disabled="busy" />
    <button v-if="hasDialogueReply(draft.messages)" :disabled="busy || !landscape || editingGuide" @click="regenerate">重生成最新回复</button>
    <button @click="editGuide">修改附加指示（先停止生成）</button>
    <div v-if="editingGuide">
      <label>用户附加指示<textarea v-model="guide" maxlength="4000" rows="3" /></label>
      <p class="muted">调整叙事方式，不改变玩法权限、奖励或玩家控制权。</p>
      <button :disabled="busy" @click="updateGuide">保存附加指示</button><button data-sfx="ui-cancel.ogg" :disabled="busy" @click="editingGuide = false; guide = run.narrationPreferences.customGuide">取消修改</button>
    </div>
    <button :disabled="busy || !landscape" @click="abandoning = true">放弃本次{{ noun }}</button>
    <div v-if="abandoning"><p>删除本次未结算对话并释放预占，不写入正式记忆。</p><button :disabled="busy || !landscape" @click="abandon">确认放弃，不保存</button><button :disabled="busy" @click="abandoning = false">保留这段{{ noun }}</button></div>
    <slot name="reload" /></div>
  </section>
</template>

<style scoped>
.composer{position:sticky;bottom:0;background:var(--paper,#faf7ee);padding:8px 0 max(8px,env(safe-area-inset-bottom));display:flex;gap:12px;align-items:end;z-index:1}.composer label{flex:1;margin:0}.composer textarea{min-height:48px;max-height:96px;resize:vertical}.composer button{flex-shrink:0;margin:0;min-height:48px}.ai-dialogue button{margin:4px 8px 8px 0}
</style>
