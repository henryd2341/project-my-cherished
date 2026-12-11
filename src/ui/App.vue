<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { TabsRoot, TabsList, TabsTrigger, TabsContent } from 'reka-ui'
import { ZodError } from 'zod'
import { useGameStore } from '../application/store'
import { createFamily, gameWriteError, updateProfile } from '../application/game'
import { endMonth } from '../application/month'
import { gameDB, readAsset, readGarment } from '../persistence/repository'
import { adoption, dispositions, grade, initialPersonality, initialSavings, jobs, livingCost, monthlyActionPoints } from '../content/rules'
import type { Command, NewGame } from '../domain/state'
import Panel from './Panel.vue'
import AiSettings from './AiSettings.vue'
import AudioSettings from './AudioSettings.vue'
import ShortcutSettings from './ShortcutSettings.vue'
import GuideButton from './GuideButton.vue'
import GuideBook from './GuideBook.vue'
import { useGameGuide } from './guide'
import { playEffect, setSceneMusic } from './audio'
import type { Music } from '../content/audio'
import { eventActivities } from '../content/events'
import Wardrobe from './Wardrobe.vue'
import CustomDress from './CustomDress.vue'
import Backpack from './Backpack.vue'
import MonthlyPanel from './MonthlyPanel.vue'
import InteractionPanel from './InteractionPanel.vue'
import HistoryPanel from './HistoryPanel.vue'
import GrowthPanel from './GrowthPanel.vue'
import DailyPanel from './DailyPanel.vue'
import LocationScene from './LocationScene.vue'
import TravelMap from './TravelMap.vue'
import { locations, type LocationId } from '../content/daily'
import SavePanel from './SavePanel.vue'
import ContextPreview from './ContextPreview.vue'
import type { WorkId } from '../domain/interaction'
import type { EventNodeId } from '../domain/events'
import { activities } from '../content/activities'
import { encounters } from '../content/exploration'
import { isWorkActivity } from '../content/work'
import DaughterFigure from './DaughterFigure.vue'
import type { GarmentDesign } from '../domain/garment'
import { garmentPresets } from '../content/wardrobe/presets'
import { background, icon, portrait, type Schoolmate } from './art'

const homeStyle = { backgroundImage: `url("${background('home')}")` }
const defaultAvatar = portrait('parent')
const store = useGameStore()
const props = defineProps<{ newGame: boolean }>()
const emit = defineEmits<{ playing: []; title: [] }>()
const run = computed(() => props.newGame ? null : store.run)
const equipped=shallowRef<GarmentDesign>()
const landscape = useMediaQuery('(min-aspect-ratio: 1/1)')
const busy = ref(false)
const loaded = ref(false)
const opening = shallowRef<'loading' | 'unavailable' | typeof import('./OpeningFilm.vue')['default']>()
const error = ref('')
const notice = ref('')
const form = reactive<NewGame>({ parentName: '', parentRole: 'father', jobId: 'porter', appearance: '', familyLife: '', daughterName: '梅芙' })
const edit = reactive({ parentName: '', daughterName: '', appearance: '' })
const createCommand: Command = { runId: crypto.randomUUID(), commandId: crypto.randomUUID(), expectedRevision: 0 }
let requireEmptyRuns = true
let editCommand: Command | undefined
const settingsOpen = ref(false), savesOpen = ref(false)
const place = ref<LocationId>('home'), mapOpen = ref(false)
const scene = ref<HTMLElement>()
const { page: guidePage, open: guideOpen, seen: guideSeen, restoreFocus: afterGuide } = useGameGuide(scene, landscape,
  () => run.value?.monthIndex === 0 && (run.value.phase === 'month_setup' || run.value.phase === 'studying'))
let arrived = false
function travelTo(id: LocationId) {
  if (place.value !== id) void playEffect('travel-footsteps.ogg')
  place.value = id
}
function visit(id: LocationId) {
  travelTo(id); arrived = true; mapOpen.value = false
}
function focusArrival(event: Event) {
  if (arrived) { event.preventDefault(); scene.value?.focus({preventScroll:true}); arrived = false }
}
watch(() => run.value?.runId, (id, previous) => {
  if (previous && !id && !props.newGame) emit('title')
  place.value = store.draft?.locationId ?? 'home'
}, { immediate:true })
const monthlyOpen = ref(false), interactionOpen = ref(false), shopOpen = ref(false)
const endOpen = ref(false)
const endBlocked = computed(() => gameWriteError(run.value, landscape.value)?.message || (run.value?.phase !== 'free_action' ? '请先完成本月安排。' : ''))
let endCommand: Command | undefined, openNextMonth = false
function setEndOpen(open: boolean) {
  if (busy.value || (open && (!run.value || endBlocked.value))) return
  if (open && run.value) endCommand = { runId: run.value.runId, commandId: crypto.randomUUID(), expectedRevision: run.value.revision }
  error.value = ''; endOpen.value = open
}
async function confirmEnd() {
  const command = endCommand
  if (!command || !endOpen.value || endBlocked.value) return
  await act(async () => {
    await store.apply(() => endMonth(command, () => landscape.value))
    openNextMonth = true; endOpen.value = false
  })
}
function afterEndClose(event: Event) {
  if (openNextMonth) {
    event.preventDefault(); openNextMonth = false; monthlyOpen.value = true
  } else if (endBlocked.value) {
    event.preventDefault(); scene.value?.focus({preventScroll:true})
  }
}
async function reloadEnd() {
  await load()
  if (!error.value) setEndOpen(false)
}
const schoolmate = ref<Schoolmate>()
const selectedWork = ref<WorkId>(), selectedExploration = ref(false), selectedEvent = ref<EventNodeId>()
const placeMusic: Record<LocationId, Music> = { home:'location-home.ogg', academy:'location-academy.ogg', market:'location-market.ogg', windmill_square:'location-windmill-square.ogg', riverbank:'location-riverbank.ogg' }
watch((): Music => {
  if (opening.value && opening.value !== 'unavailable') return 'theme-opening-memory.ogg'
  if (props.newGame || (monthlyOpen.value && run.value?.phase === 'review')) return placeMusic.home
  const event = store.draft?.event?.nodeId ?? selectedEvent.value
  if (interactionOpen.value && event) return eventActivities[event].chainId === 'exchange' ? 'mood-lively-bustle.ogg' : 'mood-quiet-reflection.ogg'
  return placeMusic[place.value]
}, setSceneMusic, { immediate:true })
const interactionHeading = computed(() => {
  const draft = store.draft
  if (draft?.mode === 'fixed' && draft.exploration) return encounters[draft.exploration.cursor]!.title
  const id = draft?.activityId ?? selectedWork.value ?? selectedEvent.value ?? (selectedExploration.value ? 'explore_river' : undefined)
  return id && !('target' in activities[id]) ? activities[id].title : '交流'
})
const draftAway = computed(() => store.draft && store.draft.locationId !== place.value ? store.draft : undefined)
const pendingNoun = computed(() => store.draft?.event ? '事件' : store.draft?.exploration ? '探索' : store.draft && isWorkActivity(store.draft.activityId) ? '工作' : '交流')
const talkEntry = computed(() => store.draft ? !draftAway.value : place.value === 'home' || place.value === 'academy')
const interactionTitle = computed(() => store.draft ? '继续未结算' + pendingNoun.value : selectedEvent.value ? '地点事件' : selectedExploration.value ? '河岸探索' : selectedWork.value ? '固定工作' : place.value === 'home' ? '与女儿交流' : '与同学交流')
let opener: HTMLElement | null = null
watch(interactionOpen, open => {
  if (open) {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const draft = store.draft
    if (draft) {
      selectedEvent.value = draft.event?.nodeId
      selectedExploration.value = !!draft.exploration
      selectedWork.value = isWorkActivity(draft.activityId) ? draft.activityId : undefined
    }
  } else { selectedWork.value = undefined; selectedExploration.value = false; selectedEvent.value = undefined; schoolmate.value = undefined }
}, {flush:'sync'})
function focusAfterInteraction(event: Event) {
  event.preventDefault()
  const target = opener?.isConnected && opener !== document.body && !opener.matches(':disabled') ? opener : scene.value
  target?.focus({preventScroll:true})
}
async function returnToDraft() {
  if (!draftAway.value) return
  travelTo(draftAway.value.locationId)
  await nextTick(); scene.value?.focus({preventScroll:true})
}
const copiedDesign = ref<string>()
watch(shopOpen, open => { if (!open) copiedDesign.value = undefined })
function focusAfterShop(event: Event) {
  if (place.value !== 'windmill_square') {
    event.preventDefault()
    scene.value?.querySelector<HTMLButtonElement>('button[aria-label="背包"]')?.focus()
  }
}
async function editCopy(id: string) {
  await nextTick(); copiedDesign.value = id; shopOpen.value = true
}
function openWork(id: WorkId) {
  selectedWork.value = id; interactionOpen.value = true
}
function openExploration() {
  selectedExploration.value = true; interactionOpen.value = true
}
function openEvent(id: EventNodeId) {
  selectedEvent.value = id; interactionOpen.value = true
}
function talkTo(npc: Schoolmate) {
  schoolmate.value = npc; interactionOpen.value = true
}
const avatar = ref<Blob>()
const avatarUrl = ref(defaultAvatar)
let objectUrl: string | undefined
const date = computed(() => {
  const offset = 8 + (run.value?.monthIndex ?? 0)
  return `光辉历 ${1588 + Math.floor(offset / 12)} 年 ${offset % 12 + 1} 月`
})
const monthName = computed(() => ['九月', '十月', '十一月', '十二月', '一月', '二月'][run.value?.monthIndex ?? 0])

async function act(work: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true; error.value = ''; notice.value = ''
  try { await work() } catch (failure) {
    error.value = failure instanceof ZodError ? failure.issues.map(issue => issue.message).join('；') : failure instanceof Error ? failure.message : '操作未保存，请重试。'
  } finally { busy.value = false }
}
async function load() {
  await act(async () => {
    await store.refresh(); loaded.value = true
    if (!store.run && !props.newGame) { emit('title'); return }
    if (store.run && props.newGame) emit('playing')
    if (settingsOpen.value && run.value) {
      Object.assign(edit, { parentName: run.value.profile.parentName, daughterName: run.value.profile.daughterName, appearance: run.value.profile.appearance })
      avatar.value = undefined; editCommand = undefined
    }
  })
}
function selectAvatar(event: Event) {
  avatar.value = (event.target as HTMLInputElement).files?.[0]
  editCommand = undefined
}
async function start() {
  await act(async () => {
    await store.apply(() => createFamily(createCommand, { ...form }, () => landscape.value, avatar.value, requireEmptyRuns))
    avatar.value = undefined
    opening.value = 'loading'
    emit('playing')
    void import('./OpeningFilm.vue').then(
      film => { if (opening.value === 'loading') opening.value = film.default },
      () => { if (opening.value === 'loading') opening.value = 'unavailable' },
    )
  })
}
async function finishOpening() {
  opening.value = undefined
  await nextTick(); scene.value?.focus({ preventScroll: true })
}
async function saveProfile() {
  if (!run.value) return
  editCommand ??= { runId: run.value.runId, commandId: crypto.randomUUID(), expectedRevision: run.value.revision }
  const command = editCommand
  await act(async () => {
    await store.apply(() => updateProfile(command, { ...edit }, avatar.value))
    avatar.value = undefined; editCommand = undefined; notice.value = '个人资料已保存。历史原文保持不变。'
  })
}
watch(edit, () => { editCommand = undefined })
watch(mapOpen, open => { if (open) void load() })
watch(settingsOpen, open => {
  if (open && run.value) {
    Object.assign(edit, { parentName: run.value.profile.parentName, daughterName: run.value.profile.daughterName, appearance: run.value.profile.appearance })
    avatar.value = undefined; error.value = ''; notice.value = ''; editCommand = undefined
  }
})
watch(()=>[run.value?.runId,run.value?.equippedGarmentId],async(_,__,onCleanup)=>{
  let stale=false
  onCleanup(()=>{stale=true})
  equipped.value=undefined
  const current=run.value
  if(!current)return
  try {const row=await readGarment(current.runId,current.equippedGarmentId);if(!stale)equipped.value=row.design}
  catch(failure){if(!stale)error.value=failure instanceof Error?failure.message:'无法读取当前成衣。'}
}, { immediate:true })
watch(() => [run.value?.runId, run.value?.profile.avatarAssetId], async ([, id], _, onCleanup) => {
  let stale = false
  onCleanup(() => { stale = true })
  if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = undefined }
  avatarUrl.value = defaultAvatar
  if (!id || id === 'default-parent' || !run.value) return
  try {
    const asset = await readAsset(run.value.runId, id)
    if (stale) return
    if (!asset) throw new Error('头像资源缺失，请重新上传。')
    objectUrl = URL.createObjectURL(asset.blob); avatarUrl.value = objectUrl
  } catch (failure) { if (!stale) error.value = failure instanceof Error ? failure.message : '无法读取头像' }
}, { immediate:true })
async function openScreen() {
  if (props.newGame) {
    await act(async () => { requireEmptyRuns = await (await gameDB()).count('runs') === 0; loaded.value = true })
    await nextTick(); document.querySelector<HTMLElement>('.creation h1')?.focus({ preventScroll:true })
  } else {
    if (store.run) loaded.value = true
    else await load()
    await nextTick(); scene.value?.focus()
  }
}
onMounted(openScreen)
onUnmounted(() => { if (objectUrl) URL.revokeObjectURL(objectUrl) })
</script>

<template>
  <main>
    <div v-if="!loaded" class="loading"><h1>My Cherished</h1><p role="status">{{ busy ? '正在读取本地进度…' : '尚未读入进度' }}</p><p role="alert">{{ error }}</p><button :disabled="busy" @click="openScreen">重新读取</button> <button data-sfx="ui-cancel.ogg" :disabled="busy" @click="emit('title')">返回主界面</button></div>
    <section v-else-if="newGame" class="welcome" aria-label="新游戏">
      <aside class="welcome-leaf" aria-labelledby="welcome-year">
        <div class="welcome-memory">
          <p class="eyebrow">光辉历 1588 · 秋</p>
          <h2 id="welcome-year">相遇的那年</h2>
          <div class="welcome-portrait"><DaughterFigure :design="garmentPresets[0]!.design" :name="form.daughterName || '女儿'" /></div>
          <p class="welcome-caption"><strong>{{ form.daughterName || '女儿' }}</strong>　10 岁</p>
          <p class="welcome-school">皇家学院 · 新生</p>
          <p class="welcome-keepsake">她五岁那年，你在河岸花丛中收养了她。</p>
          <details class="welcome-story"><summary>关于{{ form.daughterName || '女儿' }}</summary>
            <p>{{ adoption }}</p><p>初始性格：{{ initialPersonality }}</p>
          </details>
        </div>
      </aside>
      <form class="creation" @submit.prevent="start">
        <header class="register-heading"><img :src="icon('goodness')" alt=""><h1 tabindex="-1">家庭登记</h1><span aria-hidden="true">01</span></header>
        <div class="register-fields">
          <div class="register-parent">
            <label class="register-line">家长姓名<input v-model="form.parentName" placeholder="请输入姓名" required maxlength="40" autocomplete="off"></label>
            <fieldset class="register-role"><legend class="sr-only">身份</legend><span aria-hidden="true">身份</span>
              <label><input v-model="form.parentRole" type="radio" name="parent-role" value="father"><span>父亲</span></label>
              <label><input v-model="form.parentRole" type="radio" name="parent-role" value="mother"><span>母亲</span></label>
            </fieldset>
          </div>
          <label class="register-line">女儿姓名<input v-model="form.daughterName" required maxlength="40" autocomplete="off"></label>
          <label class="register-line">家长职业<select v-model="form.jobId"><option v-for="(job, id) in jobs" :key="id" :value="id">{{ job.name }} · 月入 {{ job.income }} 币</option></select></label>
        </div>
        <details class="register-extras"><summary><span>补充家庭资料（选填）<small>家长外貌、家庭生活、家长头像</small></span></summary>
          <div class="register-extra-fields">
            <label>家长外貌<textarea v-model="form.appearance" maxlength="2000" rows="2" placeholder="用文字描述家长的外貌"></textarea></label>
            <label>家庭生活<textarea v-model="form.familyLife" maxlength="4000" rows="2" placeholder="例如，你们平时怎样度过傍晚；只补充背景，不改变收养经历或数值"></textarea></label>
            <label for="new-parent-avatar">家长头像（选填）</label><input id="new-parent-avatar" type="file" accept="image/png,image/jpeg,image/webp" aria-describedby="avatar-limits" @change="selectAvatar">
            <small id="avatar-limits">静态 PNG / JPEG / WebP，≤5 MiB，宽高≤4096；保存为≤512像素。</small>
          </div>
        </details>
        <div class="register-balance"><span><img :src="icon('coin')" alt="">首月结余</span>
          <div><output aria-label="首月结余">{{ initialSavings + jobs[form.jobId].income - livingCost }} 币</output>
            <p>储蓄 {{ initialSavings }} ＋ 收入 {{ jobs[form.jobId].income }} − 生活费 {{ livingCost }}</p></div>
        </div>
        <p class="register-note">职业与家庭生活创建后不可修改。</p>
        <p v-if="!landscape" role="status">请转为横屏后创建家庭。你仍可填写资料。</p>
        <p v-if="error" role="alert" class="error">{{ error }} <button type="button" :disabled="busy" @click="load">重新读取进度</button></p>
        <footer class="register-actions"><button data-sfx="ui-cancel.ogg" type="button" :disabled="busy" @click="emit('title')">返回主界面</button>
          <button class="primary" :disabled="busy || !landscape">{{ busy ? '正在保存…' : '创建家庭，进入第一月' }} <span aria-hidden="true">▸</span></button></footer>
      </form>
    </section>
    <div v-else-if="typeof opening === 'string'" class="loading"><p role="status">{{ opening === 'loading' ? '正在展开序章…' : '序章未能载入，家庭进度已保存。' }}</p><button @click="finishOpening">直接进入第一月</button></div>
    <component :is="opening" v-else-if="opening && run" :profile="run.profile" @finish="finishOpening" />
    <section v-else-if="run" class="game" :data-location="place">
      <header class="hud">
        <strong>{{ date }}</strong><span data-testid="money"><img :src="icon('coin')" alt="">金币 {{ run.money }}</span><span data-testid="action-points"><img :src="icon('ap')" alt="">行动点 {{ run.actionPoints }}<template v-if="store.draft"> · 可用 {{ run.actionPoints - store.draft.reservation.actionPoints }} / 预占 {{ store.draft.reservation.actionPoints }}</template></span>
        <span v-for="(label,id) in {stress:'压力',mood:'心情',...dispositions}" :key="id" :title="grade(id,run.daughter[id])"><img :src="icon(id)" alt="">{{ label }} {{ run.daughter[id] }}</span>
      </header>
      <div ref="scene" class="scene" role="region" :aria-label="locations[place].name + '主场景'" tabindex="-1" :style="place === 'home' ? homeStyle : undefined">
        <template v-if="place === 'home'">
        <div class="scene-title"><span>家</span><h1>{{ run.profile.daughterName }}的{{ monthName }}</h1></div>
        <GuideButton class="scene-guide" page="start" />
        <DaughterFigure v-if="equipped" class="daughter" :design="equipped" :name="run.profile.daughterName" />
        </template>
        <LocationScene v-else :key="place" :location="place" :pending-activity="store.draft?.activityId" @talk="talkTo" />
        <nav aria-label="游戏指令" class="scene-nav">
          <Panel glyph="calendar" variant="schedule" :guide-page="run.phase === 'review' ? 'records' : 'month'" v-model:open="monthlyOpen" :title="run.phase === 'review' ? '半年回顾' : '本月安排'" :description="run.phase === 'review' ? '根据本地已保存的状态与经历回顾这半年。' : '月初选择方针和课程，也可在这里回看本月安排的结果。'"><MonthlyPanel :landscape="landscape" /></Panel>
          <Panel glyph="outing" variant="journey" v-model:open="mapOpen" title="地图" description="从公国全域或市街图选择目的地，移动不消耗行动点。" @close-auto-focus="focusArrival"><TravelMap :current="place" :busy="busy" @visit="visit" /><p v-if="error" role="alert">{{ error }} <button :disabled="busy" @click="load">重新读取</button></p></Panel>
          <Backpack :landscape="landscape" @copied="editCopy" />
          <Panel glyph="growth" variant="schoolbook" guide-page="records" title="成长档案" description="翻阅学籍、人际关系与家庭资料。"><GrowthPanel :run="run" :outfit="equipped?.name" /></Panel>
          <Panel glyph="history" variant="ledger" guide-page="records" title="经历档案" description="只展示已经确认的经历，可按月份和参与人物回看完整原文。"><HistoryPanel :landscape="landscape" /></Panel>
          <Panel title="结束本月" variant="schedule" guide-page="month" :without-trigger="run.phase === 'review'" :disabled-reason="endBlocked" :open="endOpen" @update:open="setEndOpen" @close-auto-focus="afterEndClose" description="确认后才会结束本月。">
            <template #trigger><img class="command-icon" src="./assets/icons/hourglass.svg" alt="">结束本月</template>
            <section class="month-end">
              <p class="eyebrow">{{ date }}</p>
              <p>{{ run.actionPoints ? '剩余的 ' + run.actionPoints + ' 行动点将不会保留。' : '本月的行动点已用完。' }}</p>
              <p>{{ run.monthIndex === 5 ? '结束后进入只读的半年回顾，不再开启新月份。' : '进入下个月，结算工资与生活费，行动点恢复为 ' + monthlyActionPoints + '。' }}</p>
              <p v-if="endBlocked">{{ endBlocked }}</p>
              <p v-if="error" class="error" role="alert">{{ error }} <button :disabled="busy" @click="reloadEnd">重新读取本月进度</button></p>
              <div class="month-end-actions"><button class="primary" :disabled="busy" @click="setEndOpen(false)">继续留在本月</button><button :disabled="busy || !!endBlocked" @click="confirmEnd">确认结束本月</button></div>
            </section>
          </Panel>
          <Panel glyph="save" label="存档" variant="savebox" compact v-model:open="savesOpen" title="存档与备份" description="命名检查点、独立读档与完整 JSON 备份。"><SavePanel @title="emit('title')" /></Panel>
          <Panel glyph="settings" variant="preferences" compact v-model:open="settingsOpen" title="设置" description="调整家庭资料、模型连接、请求预览与游戏音量。">
            <TabsRoot v-slot="{ modelValue }" :default-value="'背景设置' as string" :unmount-on-hide="false" class="settings-tabs">
              <TabsList class="settings-tablist" aria-label="设置分类"><TabsTrigger v-for="tab in ['背景设置','模型与连接设置','请求上下文检查','系统设置']" :key="tab" :value="tab">{{ tab }}</TabsTrigger></TabsList>
              <TabsContent value="背景设置" class="desk-paper">
                <form class="profile-sheet" @submit.prevent="saveProfile">
                  <div class="profile-portrait"><img class="avatar" :src="avatarUrl" alt="家长头像"><strong>{{ run.profile.parentRole === 'father' ? '父亲' : '母亲' }} · {{ jobs[run.profile.jobId].name }}</strong>
                    <label class="portrait-upload">更换头像<input type="file" aria-label="更换头像" accept="image/png,image/jpeg,image/webp" @change="selectAvatar"></label>
                    <small>静态 PNG、JPEG 或 WebP<br>≤5 MiB · 边长≤4096</small><small v-if="avatar">已选择新头像，保存后生效。</small>
                  </div>
                  <div class="profile-fields">
                    <div class="fields"><label>家长姓名<input v-model="edit.parentName" required maxlength="40"></label><label>女儿姓名<input v-model="edit.daughterName" required maxlength="40"></label></div><label>家长外貌<textarea v-model="edit.appearance" maxlength="2000" rows="5"></textarea></label>
                    <p class="desk-note">修改资料不会改写历史原文。</p>
                    <p v-if="error" role="alert" class="error">{{ error }}</p><p v-if="notice" role="status">{{ notice }}</p>
                    <p v-if="run.pendingInteractionId">未结算互动期间不能修改人物资料；模型与连接设置仍可调整。</p>
                    <div class="profile-actions"><button type="button" :disabled="busy" @click="load">重新读取进度</button><button class="primary" :disabled="busy || !!run.pendingInteractionId">保存个人资料</button></div>
                  </div>
                </form>
              </TabsContent>
              <TabsContent value="模型与连接设置" class="desk-paper"><AiSettings /></TabsContent>
              <TabsContent value="系统设置" class="desk-paper"><template v-if="modelValue === '系统设置'"><AudioSettings /><ShortcutSettings /></template></TabsContent>
              <TabsContent value="请求上下文检查" class="desk-paper"><ContextPreview :key="run.runId" :run-id="run.runId" /></TabsContent>
            </TabsRoot>
          </Panel>
        </nav>
      </div>
      <DailyPanel :key="run.runId + place" :location="place" :landscape="landscape" @work="openWork" @explore="openExploration" @event="openEvent">
        <template #scene-actions>
          <Panel glyph="talk" :without-trigger="!talkEntry" variant="talk" :guide-page="interactionHeading === '交流' ? 'talk' : 'index'" :heading="interactionHeading" v-model:open="interactionOpen" :title="interactionTitle" description="对话可保存后继续；固定经过先预览再确认，放弃不结算。" @close-auto-focus="focusAfterInteraction">
            <InteractionPanel :parent-avatar="avatarUrl" :landscape="landscape" :location="place" :initial-schoolmate="schoolmate" :initial-work="selectedWork" :initial-exploration="selectedExploration" :initial-event="selectedEvent" @defer="interactionOpen = false" />
          </Panel>
          <button data-sfx="manual" v-if="draftAway" @click="returnToDraft"><span>前往{{ locations[draftAway.locationId].name }}<small>有未结算{{ pendingNoun }}</small></span></button>
          <Panel glyph="wardrobe" variant="boutique" :without-trigger="place!=='windmill_square'" v-model:open="shopOpen" @close-auto-focus="focusAfterShop" title="服装店" description="试穿现货或定制连衣裙，买好的成衣收入背包的衣橱。">
            <TabsRoot class="settings-tabs" :default-value="copiedDesign ? 'custom' : 'stock'" :unmount-on-hide="false">
              <div class="boutique-counter"><TabsList class="settings-tablist" aria-label="服装店柜台"><TabsTrigger value="stock">现货成衣</TabsTrigger><TabsTrigger value="custom">定制连衣裙</TabsTrigger></TabsList>
                <span><img :src="icon('coin')" alt="">持有 {{ run.money }} 币</span>
              </div>
              <TabsContent value="stock" class="desk-paper"><Wardrobe mode="shop" :landscape="landscape" /></TabsContent>
              <TabsContent value="custom" class="desk-paper"><CustomDress :landscape="landscape" :initial-design="copiedDesign" /></TabsContent>
            </TabsRoot>
          </Panel>
        </template>
        <template #default>
          <img class="speaking-portrait" :src="portrait('daughter')" :alt="run.profile.daughterName + '的头像'"><div><strong>{{ run.profile.daughterName }}</strong><p v-if="landscape">{{ run.phase === 'review' ? '我们一起翻翻这半年的手帐吧。' : store.draft?.locationId === 'home' ? '刚才的事，我们还没聊完呢。' : run.phase === 'free_action' ? '今天有空，我们去哪里走走？' : '这个月的课，要怎么安排呢？' }}</p><p v-else role="status">请旋转为横屏继续游玩。设置和查看进度仍然可用。</p></div><div class="family-seal"><img class="avatar" :src="avatarUrl" alt="家长头像"><span>{{ run.profile.parentName }}的家</span></div>
        </template>
      </DailyPanel>
      <Panel without-trigger variant="guide" title="玩法指南" description="查阅玩法后，关闭指南即可回到原处。" v-model:open="guideOpen" @open-auto-focus="guideSeen = true" @close-auto-focus="afterGuide"><GuideBook v-model="guidePage" /></Panel>
      <p v-if="error && !settingsOpen && !mapOpen && !endOpen" class="error" role="alert">{{ error }} <button :disabled="busy" @click="load">重新读取进度</button></p>
    </section>
  </main>
</template>
