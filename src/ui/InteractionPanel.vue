<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ZodError } from 'zod'
import { useGameStore } from '../application/store'
import { beginInteraction, chooseEvent, chooseExploration, previewInteraction, confirmInteraction, abandonInteraction, interactionUnavailable, workUnavailable, eventUnavailable } from '../application/interaction'
import { conversations } from '../content/conversations'
import { activities } from '../content/activities'
import { locations, type LocationId } from '../content/daily'
import { workActivities, isWorkActivity } from '../content/work'
import { encounters, explorationActivity } from '../content/exploration'
import { eventActivities, eventOptions, eventLocation } from '../content/events'
import type { EventNodeId, EventChoice } from '../domain/events'
import { npcNames } from '../content/rules'
import { playEffect } from './audio'
import { icon, portrait, type Schoolmate } from './art'
import type { ActivityId, ConversationId, WorkId, ExplorationChoice } from '../domain/interaction'
import type { Command } from '../domain/state'
import type { CommandOutcome } from '../persistence/repository'
import NarrationBlock from './NarrationBlock.vue'
import TalkStream from './TalkStream.vue'
import SettlementChanges from './SettlementChanges.vue'
import AiDialogue from './AiDialogue.vue'
import { loadAiSettings } from '../persistence/ai-settings'
import { resolveModel } from '../ai/settings'
import { returnToDialogue } from '../application/settlement'
import QueryTrace from './QueryTrace.vue'

defineEmits<{ defer: [] }>()
const props = defineProps<{ landscape: boolean; parentAvatar: string; location: LocationId; initialSchoolmate?: Schoolmate; initialWork?: WorkId; initialExploration?: boolean; initialEvent?: EventNodeId }>()
const store = useGameStore(), run = computed(() => store.run), draft = computed(() => store.draft)
const busy = ref(false), error = ref(''), notice = ref(''), abandoning = ref(false)
const reason = computed(() => run.value ? interactionUnavailable(run.value, props.landscape) : '请先创建家庭。')
const choices = computed(() => Object.entries(conversations).filter(([, activity]) => activity.locationId === props.location && (!props.initialSchoolmate || props.initialSchoolmate === activity.target)) as [ConversationId, typeof conversations[ConversationId]][])
const work = computed(() => props.initialWork ? workActivities[props.initialWork] : undefined)
const workReason = computed(() => props.initialWork && run.value ? workUnavailable(run.value, props.initialWork, props.landscape) : '')
const working = computed(() => !!draft.value && isWorkActivity(draft.value.activityId))
const noun = computed(() => draft.value?.event || (!draft.value && props.initialEvent) ? '事件' : draft.value?.exploration || (!draft.value && props.initialExploration) ? '探索' : working.value || (!draft.value && props.initialWork) ? '工作' : '交流')
const encounter = computed(() => draft.value?.exploration ? encounters[draft.value.exploration.cursor] : undefined)
const explorationReason = computed(() => run.value ? interactionUnavailable(run.value, props.landscape, 2) : '请先创建家庭。')
const eventChoices = computed(() => run.value && draft.value?.event ? eventOptions(run.value, draft.value.event.nodeId) : [])
const eventReason = computed(() => run.value && props.initialEvent ? eventUnavailable(run.value, props.initialEvent, props.landscape) : '')
const sourceMessages = computed(() => {
  const preview = draft.value?.preview
  if (!preview || preview.change.target !== 'ai') return []
  const ids = new Set([...preview.change.values.flatMap(row => row.sourceMessageIds), ...(preview.change.jobPay?.sourceMessageIds ?? []), ...(preview.change.eventOutcome?.sourceMessageIds ?? []), ...(preview.change.personality?.sourceMessageIds ?? []), ...preview.change.relationshipNotes.flatMap(n => n.sourceMessageIds), ...preview.facts.flatMap(f => [...f.sourceMessageIds, ...f.disclosures.flatMap(d => d.sourceMessageIds)])])
  return draft.value!.messages.filter(message => ids.has(message.id))
})
const personName = (id: 'parent' | 'daughter' | keyof typeof npcNames) => id === 'parent' ? run.value!.profile.parentName : id === 'daughter' ? run.value!.profile.daughterName : npcNames[id]
const raw = ref(false)
watch([() => draft.value?.id, () => draft.value?.mode], () => { raw.value = false })
const talk = computed(() => {
  const d = draft.value
  if (!d) return
  const partners = d.participantIds.filter(id => id !== d.playerRole).map(id => ({id, name:personName(id)}))
  return { messages:d.messages, player:d.playerRole, ai:d.mode==='ai', partners, parentAvatar:props.parentAvatar, opening:activities[d.activityId].description, raw:raw.value }
})
let intent: { key: string; command: Command } | undefined
async function load() {
  if (busy.value) return
  busy.value = true; error.value = ''; notice.value = ''
  try { await store.refresh(); intent = undefined; abandoning.value = false }
  catch (failure) { report(failure) } finally { busy.value = false }
}
function report(failure: unknown) { error.value = failure instanceof ZodError ? failure.issues.map(issue => issue.message).join('；') : failure instanceof Error ? failure.message : '操作未保存，请重试。' }
async function act(key: string, operation: (command: Command) => Promise<CommandOutcome>) {
  if (busy.value || !run.value || !props.landscape) return
  intent ??= { key, command: { runId: run.value.runId, commandId: crypto.randomUUID(), expectedRevision: run.value.revision } }
  if (intent.key !== key) intent = { key, command: { runId: run.value.runId, commandId: crypto.randomUUID(), expectedRevision: run.value.revision } }
  const command = intent.command
  const actionNoun = noun.value
  busy.value = true; error.value = ''; notice.value = ''
  try {
    const result = await store.applyCommand(() => operation(command)); intent = undefined; abandoning.value = false
    if (result?.kind === 'record') {
      void playEffect('action-complete.ogg')
      notice.value = `${actionNoun}已保存，可到经历档案回看。记录编号：${result.recordId}`
    } else if (result?.kind === 'abandoned') notice.value = `已放弃本次${actionNoun}，预占行动点已释放；没有写入正式经历。`
    else if (result && 'interactionId' in result && draft.value?.id !== result.interactionId) notice.value = '此命令先前已经完成；当前显示的是最新进度，没有重新开始旧互动。'
  } catch (failure) { report(failure) } finally { busy.value = false }
}
function start(id: ActivityId, mode: 'fixed' | 'ai' = 'fixed') { return act(`begin:${id}:${mode}`, async command => { if (mode === 'ai') resolveModel((await loadAiSettings()).settings, 'dialogue'); return beginInteraction(command, id, () => props.landscape, mode) }) }
function choose(choice: ExplorationChoice) { const id = draft.value!.id; return act(`choice:${id}:${choice}`, command => chooseExploration(command, id, choice, () => props.landscape)) }
function chooseNode(choice: EventChoice) { const id = draft.value!.id; return act(`event:${id}:${choice}`, command => chooseEvent(command, id, choice, () => props.landscape)) }
function preview() { const id = draft.value!.id; return act(`preview:${id}`, command => previewInteraction(command, id, () => props.landscape)) }
function confirm() { const id = draft.value!.id, candidate = draft.value!.preview!.id; return act(`confirm:${candidate}`, command => confirmInteraction(command, id, candidate, () => props.landscape)) }
function returnChat() { const id = draft.value!.id; return act(`return:${id}`, command => returnToDialogue(command, id, () => props.landscape)) }
function abandon() { const id = draft.value!.id; return act(`abandon:${id}`, command => abandonInteraction(command, id, () => props.landscape)) }
onMounted(load)
</script>

<template>
  <section class="interaction" :class="{'active-talk':talk}">
    <p v-if="draft && draft.locationId !== location">未结算互动在{{ locations[draft.locationId].name }}。请返回该地点继续。</p>
    <template v-else-if="draft && talk">
      <div class="talk-context"><span>{{ locations[draft.locationId].name }} · {{ draft.playerRole === 'parent' ? '扮演家长' : '扮演女儿' }}</span><span v-if="noun === '交流' || encounter">{{ activities[draft.activityId].title }}</span><span class="reservation" :title="'可用 '+(run!.actionPoints-draft.reservation.actionPoints)+' / '+run!.actionPoints+' 行动点；关闭或刷新后可继续。'">未结算 · 已预占 {{ draft.reservation.actionPoints }} 点</span>
        <button v-if="draft.mode !== 'ai' || draft.stage !== 'dialogue'" class="read-toggle" :aria-pressed="raw" @click="raw=!raw">{{ raw ? '返回排版' : '查看原文' }}</button>
      </div>
      <AiDialogue v-if="draft.mode === 'ai' && draft.stage === 'dialogue'" :key="draft.id" :landscape="landscape">
        <template #flow="{partial}"><TalkStream v-bind="talk" :partial="partial" /></template>
        <template #reader-action><button :aria-pressed="raw" @click="raw=!raw"><img :src="icon('study')" alt="">{{ raw ? '返回排版' : '查看原文' }}</button></template>
        <template #reload><button :disabled="busy" @click="load">重新读取互动</button></template>
      </AiDialogue>
      <template v-else>
      <TalkStream :key="draft.id" v-bind="talk" />
      <section v-if="draft.mode === 'fixed' && draft.event && !draft.event.choice" aria-label="事件分支">
        <p>礼貌退出会在结算时消耗 1 行动点并结束这条事件链；放弃不扣点。</p>
        <button v-for="option in eventChoices" :key="option.id" :disabled="busy || !landscape" @click="chooseNode(option.id)">{{ option.label }}</button>
      </section>
      <section v-if="draft.mode === 'fixed' && encounter && !draft.exploration!.choice" aria-label="探索分支">
        <p>只选一个分支；直接结束没有数值收益，确认仍消耗 2 行动点。放弃则不扣点。</p>
        <button v-for="option in encounter.choices" :key="option.id" :disabled="busy || !landscape" @click="choose(option.id)">{{ option.label }}</button>
      </section>
      <section v-if="draft.preview" class="settlement" aria-label="结算预览">
        <h3>结算预览 · 尚未生效</h3>
        <SettlementChanges :activity-id="draft.activityId" :change="draft.preview.change" />
        <p v-if="draft.mode === 'ai' && draft.event">请逐项核对参与、同意和各人的边界是否在原文中说清；不明确就返回对话澄清，不代替任何人默认同意。</p>
        <p v-if="draft.exploration">确认后进入下一个遭遇；放弃不推进轮换。</p>
        <p>确认时消耗 {{ draft.preview.cost.actionPoints }} 行动点、{{ draft.preview.cost.money }} 币；行动点 {{ run!.actionPoints }} → {{ run!.actionPoints - draft.preview.cost.actionPoints }}。未列出的数值不变。</p>
        <h4>将保存的经历与事实</h4><p>{{ draft.preview.summary }}</p>
        <template v-if="draft.mode === 'ai'">
          <article v-for="fact in draft.preview.facts" :key="fact.id"><p v-if="fact.text !== draft.preview.summary">{{ fact.text }}</p><p>知情者：{{ fact.knownBy.map(personName).join('、') }}<span v-if="fact.supersedesFactId">；更新事实 {{ fact.supersedesFactId }}</span></p><p v-for="disclosure in fact.disclosures" :key="disclosure.characterId">告知 {{ personName(disclosure.characterId) }}：{{ disclosure.method }}</p></article>
          <p v-if="!draft.preview.facts.length" class="muted">{{ draft.event ? '节点结果、完整对话与摘要仍会保存；没有额外事实提议。' : '没有新增长期事实；完整对话与摘要仍会保存。' }}</p>
          <details v-if="sourceMessages.length"><summary>核对变化依据（{{ sourceMessages.length }} 条原文）</summary><p v-for="message in sourceMessages" :key="message.id">{{ message.speakerName }}：{{ message.text }}<br><small>{{ message.id }}</small></p></details>
          <QueryTrace v-if="draft.settlementTrace" :trace="draft.settlementTrace" />
          <button data-sfx="ui-cancel.ogg" :disabled="busy || !landscape" @click="returnChat">返回对话澄清 · 丢弃本次候选</button>
        </template>
        <p v-else class="muted">知情者：{{ draft.participantIds.map(personName).join('、') }}。固定文本不改写长期性格。</p>
        <button data-sfx="manual" class="primary" :disabled="busy || !landscape" @click="confirm">确认结算 · 消耗 {{ draft.preview.cost.actionPoints }} 行动点</button>
      </section>
      <button v-else-if="(!encounter || draft.exploration!.choice) && (!draft.event || draft.event.choice)" class="primary" :disabled="busy || !landscape" @click="preview">结束{{ noun }}，查看结算预览</button>
      <button v-if="!abandoning" :disabled="busy || !landscape" @click="abandoning = true">放弃本次{{ noun }}</button>
      <div v-else><p>放弃会删除这段未结算互动与预览，不扣行动点，也不会进入正式记忆。</p><button :disabled="busy || !landscape" @click="abandon">确认放弃，不保存</button><button :disabled="busy" @click="abandoning = false">保留这段{{ noun }}</button></div>
      </template>
      <p v-if="!landscape">请转为横屏后继续；现在仍可阅读对话。</p>
    </template>
    <template v-else-if="initialEvent && run">
      <NarrationBlock :text="eventActivities[initialEvent].description" />
      <p v-if="!eventReason">{{ locations[eventLocation(run,initialEvent)].name }} · 扮演女儿 · 预占 1 行动点，不额外收费。</p>
      <p v-if="eventReason">{{ eventReason }}</p><button :disabled="busy || !!eventReason" class="primary" @click="start(initialEvent)">开始事件 · 预占 1 点</button>
      <button :disabled="busy || !!eventReason" @click="start(initialEvent, 'ai')">AI 事件 · 预占 1 点</button>
      <button :disabled="busy" @click="$emit('defer')">以后再说 · 不消耗资源</button>
    </template>
    <template v-else-if="initialExploration">
      <p class="eyebrow">郊外米莉斯河岸 · 扮演女儿</p><NarrationBlock :text="explorationActivity.description" />
      <p>每次只选一个分支。确认后扣 2 行动点、保存经过并推进轮换；放弃不扣点、不推进。</p>
      <p v-if="explorationReason">{{ explorationReason }}</p><button :disabled="busy || !!explorationReason" class="primary" @click="start('explore_river')">开始河岸探索 · 预占 2 点</button>
      <button :disabled="busy || !!explorationReason" @click="start('explore_river', 'ai')">AI 探索 · 预占 2 点</button>
    </template>
    <template v-else-if="work && initialWork">
      <p class="eyebrow">{{ locations[work.locationId].name }} · 扮演女儿</p><NarrationBlock :text="work.description" />
      <p>预占 1 行动点。固定基础工资 {{ work.basePay }} 币；AI 报酬提议限 {{ work.aiPay.join('–') }} 币。都按开始时压力折算，确认时压力固定 +5；AI 其他有依据的变化按活动限幅。放弃不扣点、不发工资。</p>
      <p v-if="workReason">{{ workReason }}</p><button :disabled="busy || !!workReason" class="primary" @click="start(initialWork)">开始{{ work.title }} · 预占 1 点</button>
      <button :disabled="busy || !!workReason" @click="start(initialWork, 'ai')">AI 工作：{{ work.title }}</button>
    </template>
    <template v-else-if="choices.length">
      <p class="eyebrow">{{ locations[location].name }} · {{ location === 'home' ? '扮演家长' : '扮演女儿' }}</p>
      <p>每次完整交流预占 1 行动点，确认结算才扣除。固定文本无需配置模型。</p>
      <p v-if="reason">{{ reason }}</p>
      <article v-for="[id, activity] in choices" :key="id" class="person">
        <img class="person-face" :src="portrait(activity.target === 'parent' ? 'daughter' : activity.target)" alt=""><h3>{{ activity.target === 'parent' ? run?.profile.daughterName : npcNames[activity.target] }}</h3><p>{{ activity.description }}</p>
        <button :disabled="busy || !!reason" @click="start(id)">{{ activity.title }} · 预占 1 点</button>
        <button :disabled="busy || !!reason" @click="start(id, 'ai')">AI 对话：{{ activity.target === 'parent' ? '亲子' : npcNames[activity.target] }}</button>
      </article>
    </template>
    <p v-if="notice" role="status">{{ notice }}</p><p v-if="error" role="alert" class="error">{{ error }}</p>
    <button v-if="!talk || draft?.mode !== 'ai' || draft.stage !== 'dialogue'" :disabled="busy" @click="load">重新读取互动</button>
  </section>
</template>
<style scoped>
.person{border-top:1px solid #ddd1be;padding:16px 0}.person h3{margin-top:0}.interaction button{margin:4px 8px 8px 0}.settlement{border-top:2px solid var(--accent);padding-top:8px;margin-top:20px}.interaction [role=status]{overflow-wrap:anywhere}
</style>
