<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { locations, type LocationId } from '../content/daily'
import country from './assets/maps/pyronel.webp'
import city from './assets/maps/pyronel-city.webp'
defineProps<{ current: LocationId; busy: boolean }>()
defineEmits<{ visit: [id: LocationId] }>()
const level = ref<'country'|'city'>('country'), board = ref<HTMLElement>()
async function flip(next: typeof level.value) {
  level.value = next; await nextTick(); board.value?.focus({preventScroll:true})
}
const districts = [['北街区',48,15],['西街区',9,29],['中央行政区',52,52],['东街区',87,54],['南街区',47,68],['港口',15,77]] as const
const regions = [['马亚尔共和国',68,95],['生态保护区',77,29],['城外郊区',52,55],['米莉斯河',43,42]] as const
const pins = {home:[35,30],academy:[18,47],market:[43,88],windmill_square:[73,85],riverbank:[84,19]} satisfies Record<LocationId, [number,number]>
const at=(x:number,y:number)=>({left:x+'%',top:y+'%'})
</script>
<template>
  <div ref="board" class="travel-board map-board" :aria-label="level==='country'?'公国全域地图':'派罗涅尔城市街图'" role="group" tabindex="-1">
    <img class="plate" :src="level==='country'?country:city" :alt="level==='country'?'米莉斯河贯穿派罗涅尔全域，在西南首都入海':'派罗涅尔城六区与东北郊外河岸'">
    <div class="place-sign"><small>PYRONEL　/　{{level==='country'?'地理图志':'市街图'}}</small><b>{{level==='country'?'派罗涅尔公国':'派罗涅尔城'}}</b></div>
    <span v-for="[name,x,y] in level==='country'?regions:districts" :key="name" class="map-name" :style="at(x,y)">{{ name }}</span>
    <button :disabled="busy" v-if="level==='country'" data-sfx="ui-page-turn.wav" class="map-pin" :style="at(24,71)" @click="flip('city')">派罗涅尔城 ›</button>
    <template v-else><button :disabled="busy" v-for="(pos,id) in pins" :key="id" data-sfx="manual" class="map-pin" :aria-label="locations[id].name" :aria-current="id===current ? 'location' : undefined" :style="at(...pos)" @click="$emit('visit',id)">{{ locations[id].name }}</button>
      <button :disabled="busy" data-sfx="ui-cancel.ogg" class="map-back" @click="flip('country')">‹ 公国全域</button></template>
  </div>
  <nav v-if="level==='country'" class="map-shortcuts" aria-label="快捷前往"><small>快捷前往</small><button :disabled="busy" data-sfx="manual" v-for="(place,id) in locations" :key="id" :aria-current="id===current ? 'location' : undefined" @click="$emit('visit', id)">{{ place.name }}</button></nav>
</template>
