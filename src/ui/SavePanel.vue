<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef } from 'vue'
import { AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogOverlay, AlertDialogPortal, AlertDialogRoot, AlertDialogTitle } from 'reka-ui'
import { useGameStore } from '../application/store'
import GuideButton from './GuideButton.vue'
import { exportSave, importSave, inspectSave, loadCheckpoint } from '../application/saves'
import { createCheckpoint, listCheckpoints } from '../persistence/saves'
import { gameDB } from '../persistence/repository'
import { saveLimits, type PortableSave } from '../domain/save'
import type { Command, RunState } from '../domain/state'
import { ZodError } from 'zod'

const props = defineProps<{ picking?: boolean }>()
const emit = defineEmits<{ entered: []; title: [] }>()
const store = useGameStore(), busy = ref(false), error = ref(''), notice = ref(''), name = ref(''), source = ref(store.run?.runId ?? '')
const runs = shallowRef<RunState[]>([]), checkpoints = shallowRef<Awaited<ReturnType<typeof listCheckpoints>>>([]), preview = shallowRef<PortableSave>()
const estimate = ref('正在查询…'), persistence = ref('')
const phase = { month_setup: '月初安排', studying: '课程进行中', free_action: '自由行动', review: '半年回顾' }
const selected = computed(() => runs.value.find(r => r.runId === source.value))
const storageOpen = ref(false), filePicker = ref<HTMLInputElement>()
const removing = shallowRef<RunState>(), saveIndex = ref<HTMLElement>()
let deleteTrigger: HTMLElement | null = null
function askDelete(run: RunState, event: MouseEvent) {
  deleteTrigger = event.currentTarget as HTMLElement; removing.value = run
}
async function restoreFocus(event: Event) {
  event.preventDefault(); await nextTick()
  const target = deleteTrigger?.isConnected ? deleteTrigger : saveIndex.value?.querySelector<HTMLElement>('.save-card[aria-pressed=true], .save-card, .import-save')
  target?.focus(); deleteTrigger = null
}
async function confirmDelete() {
  const run = removing.value
  if (!run) return
  await act(async () => {
    try { await store.removeRun(run.runId, run.revision) }
    catch (failure) { await refreshList(); throw failure }
    await refreshList()
    notice.value = '已删除这份存档及其检查点。'
  })
  removing.value = undefined
}
let saveIntent: { name: string; command: Command } | undefined
async function storage() {
  try {
    const usage = await navigator.storage?.estimate()
    estimate.value = usage?.usage !== undefined && usage.quota !== undefined ? `已用 ${(usage.usage / 1048576).toFixed(1)} MiB / 约 ${(usage.quota / 1048576).toFixed(1)} MiB` : '浏览器未提供存储用量。'
    persistence.value = await navigator.storage?.persisted?.() ? '已获持久存储；设备故障仍需外部备份。' : '尚未获持久存储，浏览器可能清理进度。请定期导出备份。'
  } catch { estimate.value = '无法查询浏览器存储用量。'; persistence.value = '请定期导出备份。' }
}
async function refreshList() {
  runs.value = (await (await gameDB()).getAll('runs')).sort((a,b) => b.savedAt-a.savedAt)
  if (!runs.value.some(r => r.runId === source.value)) source.value = runs.value[0]?.runId ?? ''
  checkpoints.value = source.value ? await listCheckpoints(source.value) : []
  await storage()
}
async function act(work: () => Promise<void>) {
  if (busy.value) return
  busy.value = true; error.value = ''; notice.value = ''
  try { await work() } catch (failure) { error.value = failure instanceof ZodError ? failure.issues[0]?.message ?? '存档无效。' : failure instanceof Error ? failure.message : '操作失败，旧进度未改变。' } finally { busy.value = false }
}
async function save() {
  if (!store.run) return
  const run = store.run
  if (!saveIntent || saveIntent.name !== name.value || saveIntent.command.runId !== run.runId || saveIntent.command.expectedRevision !== run.revision) saveIntent = { name: name.value, command: { runId: run.runId, expectedRevision: run.revision, commandId: crypto.randomUUID() } }
  const intent = saveIntent
  await act(async () => { await createCheckpoint(intent.command, intent.name); saveIntent = undefined; name.value = ''; source.value = run.runId; await refreshList(); notice.value = '检查点已保存。' })
}
function browse(runId: string) {
  void act(async () => { source.value = runId; preview.value = undefined; storageOpen.value = false; await refreshList() })
}
async function download(checkpointId?: string) {
  await act(async () => {
    const text = await exportSave(source.value, checkpointId), blob = new Blob([text], { type: 'application/json' }), url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = 'my-cherished-save-v1.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
    notice.value = `已生成完整备份（${(blob.size / 1048576).toFixed(2)} MiB）。${blob.size >= saveLimits.bytes * .8 ? '接近 100 MiB 上限，请妥善保管；不会截断内容。' : '请将文件保存到浏览器之外。'}`
  })
}
async function inspect(event: Event) {
  const input = event.target as HTMLInputElement, file = input.files?.[0]; preview.value = undefined
  if (!file) return
  await act(async () => { if (file.size > saveLimits.bytes) throw new Error('文件超过 100 MiB，当前进度未改变。'); preview.value = await inspectSave(await file.text()) })
  input.value = ''
}
async function load(id: string) {
  await act(async () => { await store.apply(() => loadCheckpoint(id)); if (props.picking) return emit('entered'); source.value = store.run!.runId; await refreshList(); notice.value = '已读入独立新进度。原进度和检查点均保留。' })
}
async function accept() {
  const data = preview.value
  if (!data) return
  await act(async () => { await store.apply(() => importSave(data)); if (props.picking) return emit('entered'); preview.value = undefined; storageOpen.value = false; source.value = store.run!.runId; await refreshList(); notice.value = '备份已导入为新进度。原进度未覆盖。' })
}
function resume() {
  return act(async () => {
    if (props.picking) {
      await store.refresh(source.value)
      if (!store.run) throw new Error('这份进度已不存在，请重新打开存档匣。')
      emit('entered')
    } else {
      await store.select(source.value); notice.value = '已切换到现有进度。'
    }
  })
}
async function persist() {
  await act(async () => {
    const granted = await navigator.storage?.persist?.(); await storage()
    notice.value = granted ? '持久存储申请成功。仍请保留外部备份。' : '浏览器未批准持久存储，仍可继续游玩；请导出备份。'
  })
}
onMounted(() => act(refreshList))
</script>
<template>
  <div class="save-panel">
    <aside ref="saveIndex" class="save-index" aria-label="本地进度">
      <h3>本地进度</h3>
      <nav aria-label="要查看的进度"><div v-for="r in runs" :key="r.runId" class="save-entry"><button class="save-card" :aria-pressed="source === r.runId && !storageOpen && !preview" :disabled="busy" @click="browse(r.runId)">
        <span v-if="!picking && r.runId === store.run?.runId" class="current-seal">当前</span><strong>{{ r.profile.daughterName }} · 第 {{ r.monthIndex+1 }} 月</strong>
        <small>{{ phase[r.phase] }}<template v-if="runs.length > 1"> · {{ r.runId.slice(0,8) }}</template></small><span>金币 {{ r.money }} · 行动点 {{ r.actionPoints }}</span><small v-if="r.pendingInteractionId">含未结算互动</small>
      </button><button class="save-remove" :aria-label="`删除存档：${r.profile.daughterName} · 第 ${r.monthIndex+1} 月 · ${r.runId.slice(0,8)}`" title="删除这份存档" aria-haspopup="dialog" :disabled="busy" @click="askDelete(r,$event)">×</button></div></nav>
      <div class="backup-tools">
        <div>
          <button v-if="selected" :disabled="busy" @click="download()">导出完整备份</button>
          <button class="import-save" :disabled="busy" @click="filePicker?.click()">导入 JSON</button><input ref="filePicker" hidden aria-label="选择存档 JSON" type="file" accept="application/json,.json" :disabled="busy" @change="inspect">
        </div>
        <div class="backup-links">
          <button :aria-pressed="storageOpen && !preview" :disabled="busy" @click="preview = undefined; storageOpen = true; error = ''; notice = ''">本地存储</button>
          <button data-sfx="ui-cancel.ogg" v-if="!picking" :disabled="busy" @click="emit('title')">返回主界面</button>
        </div>
      </div>
    </aside>
    <AlertDialogRoot :open="!!removing" @update:open="open => { if (!open && !busy) removing = undefined }">
      <AlertDialogPortal>
        <AlertDialogOverlay class="overlay delete-overlay" />
        <AlertDialogContent class="panel delete-prompt" @close-auto-focus="restoreFocus">
          <template v-if="removing">
            <header class="panel-heading"><AlertDialogTitle>删除这份存档？</AlertDialogTitle><GuideButton /></header>
            <strong>{{ removing.profile.daughterName }} · 第 {{ removing.monthIndex+1 }} 月</strong>
            <small>{{ removing.profile.parentName }}的家庭 · {{ removing.runId.slice(0,8) }}</small>
            <AlertDialogDescription>这份本地进度和它的所有检查点都将永久删除。其他存档和已导出的备份不受影响。<template v-if="!picking && removing.runId === store.run?.runId">删除当前进度后将返回主界面。</template></AlertDialogDescription>
            <footer><AlertDialogCancel :disabled="busy" data-sfx="ui-cancel.ogg">保留存档</AlertDialogCancel><button class="confirm-delete" :disabled="busy" @click="confirmDelete">确认删除</button></footer>
          </template>
        </AlertDialogContent>
      </AlertDialogPortal>
    </AlertDialogRoot>
    <div class="desk-paper save-page">
      <p v-if="error" role="alert" class="error">{{ error }}</p><p v-if="notice" role="status">{{ notice }}</p>
    <section v-if="preview" aria-label="导入预览"><h3>导入预览</h3>
      <h4>{{ preview.run.profile.daughterName }} · 第 {{ preview.run.monthIndex + 1 }} 月 · {{ phase[preview.run.phase] }}</h4>
      <p>金币 {{ preview.run.money }} · 行动点 {{ preview.run.actionPoints }} · {{ preview.history.length }} 条经历 · {{ preview.facts.length }} 条事实 · {{ preview.garments.length }} 件衣物</p>
      <p>{{ preview.draft ? `含未结算互动（${preview.draft.stage === 'preview' ? '已按当前规则重算预览' : '继续对话'}）` : '无未结算互动' }}</p>
      <button class="primary" :disabled="busy" @click="accept">确认导入为新进度</button><button data-sfx="ui-cancel.ogg" :disabled="busy" @click="preview = undefined">取消导入</button>
    </section>
    <section v-else-if="storageOpen"><h3>本地存储</h3><p>{{ estimate }}</p><p>{{ persistence }}</p>
    <button :disabled="busy" @click="persist">申请持久存储</button>
    <button :disabled="busy" @click="act(async () => { if (!picking) await store.refresh(); await refreshList() })">重新读取进度与用量</button></section>
    <section v-else-if="selected" aria-label="本地进度与检查点" class="checkpoint-page">
      <h3>{{ !picking && source === store.run?.runId ? '当前进度' : '所选进度' }}</h3>
      <form v-if="!picking && source === store.run?.runId" @submit.prevent="save">
        <label>检查点名称<input v-model="name" maxlength="80" required :disabled="busy" placeholder="例如：九月开学"></label>
        <button class="primary" :disabled="busy || !name.trim()">保存当前检查点</button>
      </form>
      <button v-else class="primary" :disabled="busy" @click="resume">继续这个进度</button>
      <h3>手动检查点</h3>
      <ul class="checkpoints"><li v-for="cp in checkpoints" :key="cp.id"><div><strong>{{ cp.name }}</strong><small>第 {{ cp.monthIndex + 1 }} 月 · {{ phase[cp.phase] }}</small><p v-if="cp.revoked">这段未结算互动已撤销，读档不会恢复它。</p></div><div class="checkpoint-actions"><button class="primary" :disabled="busy" :aria-label="`读档为新进度 · ${cp.name}`" @click="load(cp.id)">读档为新进度</button><button :disabled="busy" :aria-label="`导出检查点 · ${cp.name}`" @click="download(cp.id)">导出检查点</button></div></li></ul>
      <p v-if="!checkpoints.length" class="desk-note">这个进度还没有手动检查点。</p>
      <p class="save-footnote">每次成功操作都会自动保存。读档会建立独立进度，不覆盖原进度。</p>
    </section>
    <section v-else><h3>导入外部备份</h3><p>还没有本地进度。选择存档 JSON 后，可先核对内容，再导入为新进度。</p></section>
    </div>
  </div>
</template>
