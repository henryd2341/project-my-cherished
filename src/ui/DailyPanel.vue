<script setup lang="ts">
import { computed, ref } from 'vue'
import Panel from './Panel.vue'
import DailyReceipt from './DailyReceipt.vue'
import MarketShop from './MarketShop.vue'
import { dailyActivities, items, locations, type LocationId } from '../content/daily'
import { abilities } from '../content/rules'
import { useDailyActions } from './useDailyActions'
import { icon } from './art'
import { workActivities } from '../content/work'
import { interactionUnavailable, workUnavailable, eventUnavailable } from '../application/interaction'
import { nextEvent, eventLocation, eventActivities, windmillReview } from '../content/events'
import { exchangeReview } from '../content/bookExchange'
import { chainDefinitions, type ChainId, type EventNodeId } from '../domain/events'
import type { WorkId } from '../domain/interaction'

defineEmits<{ work: [id: WorkId]; explore: []; event: [id: EventNodeId] }>()
const props = defineProps<{ location: LocationId; landscape: boolean }>()
const actions = useDailyActions(() => props.landscape)
const { store, busy, error, feedback, reason, act, load } = actions
const resultTitle = ref('')
const resultOpen = ref(false)
let actionButton: HTMLButtonElement | null = null
async function doActivity(id: keyof typeof dailyActivities, event: MouseEvent) {
  const button = event.currentTarget as HTMLButtonElement
  const saved = await act({kind:'activity', id}, event)
  if ((!saved && !error.value) || !button.isConnected) return
  resultTitle.value = dailyActivities[id].name
  actionButton = button
  resultOpen.value = true
}
async function reloadResult() {
  await load()
  if (!error.value) resultOpen.value = false
}
function returnToPlace(event: Event) {
  event.preventDefault()
  const target = actionButton?.isConnected && !actionButton.disabled ? actionButton : document.querySelector<HTMLElement>('.game .scene')
  target?.focus({preventScroll:true})
}
const choices = computed(() => Object.entries(dailyActivities).filter(([, activity]) => activity.locationId === props.location) as [keyof typeof dailyActivities, typeof dailyActivities[keyof typeof dailyActivities]][])
const workChoices = computed(() => Object.entries(workActivities).filter(([, activity]) => activity.locationId === props.location) as [WorkId, typeof workActivities[WorkId]][])
const workReason = (id: WorkId) => store.run ? workUnavailable(store.run, id, props.landscape) : '请先创建家庭。'
const explorationReason = computed(() => store.run ? interactionUnavailable(store.run, props.landscape, 2) : '请先创建家庭。')
const nodesHere = computed(() => {
  const run=store.run
  return run ? (Object.keys(chainDefinitions) as ChainId[]).map(id=>nextEvent(run,id)).filter((id): id is EventNodeId => !!id && eventLocation(run,id)===props.location) : []
})
const nodeReason = (id:EventNodeId) => store.run ? eventUnavailable(store.run,id,props.landscape) : ''

</script>
<template>
  <footer class="place-dock" :class="{ 'at-home':location==='home' }">
    <div v-if="location==='home'" class="dialogue">
      <slot />
      <div class="dock-actions home-actions"><slot name="scene-actions" />
      <button v-if="store.run?.phase==='free_action'" class="home-rest" data-sfx="manual" :disabled="busy || !!reason({kind:'activity',id:'rest'})" :title="reason({kind:'activity',id:'rest'}) || '压力 −15、心情 +10'" aria-label="自由休息 · 1 行动点" aria-haspopup="dialog" @click="doActivity('rest',$event)">自由休息 <small>1 行动点</small></button>
      </div>
    </div>
    <template v-else>
      <header class="dock-heading"><h2>{{ location==='market' ? '日用品柜台' : '地点行动' }}</h2><span>{{ locations[location].name }}</span></header>
      <div class="dock-actions" :role="location==='market' ? 'region' : 'group'" :aria-label="location==='market' ? '日用品柜台' : '地点行动'">
        <button data-sfx="manual" v-for="[id,activity] in choices" :key="id" :aria-label="activity.name+' · 1 行动点'" :disabled="busy || !!reason({kind:'activity',id})" :title="reason({kind:'activity',id}) || activity.text" aria-haspopup="dialog" @click="doActivity(id,$event)"><img :src="icon(id==='observe'?'outing':id)" alt=""><span>{{ activity.name }}<small>1 行动点</small></span></button>
        <MarketShop v-if="location==='market'" :actions="actions" />
        <button v-for="[id,work] in workChoices" :key="id" :aria-label="'选择'+work.title" :disabled="busy || !!workReason(id)" :title="workReason(id) || work.description" @click="$emit('work',id)"><span>{{ work.title }}<small>工作 · 1 行动点</small></span></button>
        <button v-if="location==='riverbank'" aria-label="选择河岸探索" :disabled="busy || !!explorationReason" :title="explorationReason || '确认后消耗 2 行动点'" @click="$emit('explore')"><img :src="icon('outing')" alt=""><span>河岸探索<small>2 行动点</small></span></button>
        <slot name="scene-actions" />
        <button v-for="node in nodesHere" :key="node" class="story-action" :aria-label="'查看事件 · '+eventActivities[node].title" :disabled="busy || !!nodeReason(node)" :title="nodeReason(node) || eventActivities[node].description" @click="$emit('event',node)"><span>{{ eventActivities[node].title }}<small>事件 · {{ chainDefinitions[eventActivities[node].chainId].title }}</small></span></button>
      </div>
      <Teleport defer to="#place-details-entry">
        <Panel title="地点详情" variant="talk" :description="locations[location].name+'的地点介绍与行动条件。'">
          <div class="place-notes">
            <p class="eyebrow">{{ locations[location].name }}</p>
            <p>{{ locations[location].description }}</p>
            <p v-for="[id,activity] in choices" :key="id">{{ activity.name }}：{{ reason({kind:'activity',id}) || ('ability' in activity ? abilities[activity.ability]+' +1；不受方针或压力影响。' : activity.text) }}</p>
            <p v-for="[id,work] in workChoices" :key="id">{{ work.title }}：{{ workReason(id) || work.description }} 基础工资 {{ work.basePay }} 币，按起始压力折算。</p>
            <p v-if="location==='riverbank'">{{ explorationReason || '河岸探索消耗 2 行动点，不发金币或物品。' }}</p>
            <template v-if="location==='market'">
              <p>购买不消耗行动点。日用品收入背包，不会自动使用。</p>
              <template v-for="(item,id) in items" :key="id"><p v-if="landscape && reason({kind:'buy',id})">{{ item.name }}：{{ reason({kind:'buy',id}) }}</p></template>
            </template>
            <template v-if="store.run && (location==='academy' || location==='windmill_square')"><p>{{ windmillReview(store.run) }}</p><p>{{ exchangeReview(store.run) }}</p></template>
            <p v-for="node in nodesHere" :key="node">{{ eventActivities[node].title }}：{{ nodeReason(node) || eventActivities[node].description }}</p>
            <p v-if="error" class="error" role="alert">{{ error }}</p>
            <button :disabled="busy" @click="load">重新读取日常进度</button>
          </div>
        </Panel>
      </Teleport>
      <p v-if="!landscape" class="dock-warning" role="note" aria-label="操作限制">请转为横屏后再进行养成操作。</p>
    </template>
    <Panel v-if="resultTitle" v-model:open="resultOpen" without-trigger variant="talk" :title="resultTitle" description="本次行动的结果。" @pointer-down-outside.prevent @close-auto-focus="returnToPlace">
      <DailyReceipt v-if="feedback" :place="locations[location].name" :text="feedback">
        <button data-sfx="ui-cancel.ogg" class="primary" @click="resultOpen=false">返回场景</button>
      </DailyReceipt>
      <div v-else class="daily-receipt">
        <p class="error" role="alert">{{ error }}</p>
        <button :disabled="busy" @click="reloadResult">重新读取日常进度</button>
      </div>
    </Panel>
  </footer>
</template>
