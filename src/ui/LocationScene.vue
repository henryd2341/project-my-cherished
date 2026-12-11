<script setup lang="ts">
import { ref } from 'vue'
import GuideButton from './GuideButton.vue'
import { locations, type LocationId } from '../content/daily'
import { npcNames } from '../content/rules'
import type { ActivityId } from '../domain/interaction'
import { conversations } from '../content/conversations'
import { background, figure, icon, portrait, type Schoolmate } from './art'
defineProps<{ location: LocationId; pendingActivity?: ActivityId }>()
defineEmits<{ talk:[id:Schoolmate] }>()
const npcs = {jocelyn:[22,78],hudson:[58,70],berenice:[80,68]} as const
const selected=ref<Schoolmate>()
</script>
<template>
  <div class="travel-board place-board" role="group" :aria-label="locations[location].name" tabindex="-1">
    <img class="plate" :src="background(location)" :alt="locations[location].name+'场景'">
    <GuideButton class="scene-guide" page="start" />
    <div class="place-sign"><small>派罗涅尔</small><div class="place-caption"><h1>{{ locations[location].name }}</h1><span id="place-details-entry"></span></div></div>
    <template v-if="location==='academy'">
      <button v-for="(pos,id) in npcs" :key="id" class="camp-actor" :style="{left:pos[0]+'%',top:pos[1]+'%'}" :aria-label="'与'+npcNames[id]+'交流'" :aria-pressed="selected===id" @click="selected=selected===id?undefined:id">
        <img class="standing" :src="figure(id)" alt=""><img class="talk-mark" :src="icon('talk')" alt=""><span>{{ npcNames[id].split('·')[0] }}</span>
      </button>
    </template>
    <div class="place-bottom">
      <div v-if="location==='academy' && selected" class="npc-intro">
        <img :src="portrait(selected)" alt=""><div><b>{{ npcNames[selected] }}</b><button :disabled="!!pendingActivity && pendingActivity !== `talk_${selected}`" aria-haspopup="dialog" @click="$emit('talk',selected)">{{ conversations[`talk_${selected}`].title }} ›</button></div>
        <button aria-label="收起话题" @click="selected=undefined">×</button>
      </div>

    </div>
  </div>
</template>
