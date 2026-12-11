<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { items } from '../content/daily'
import { useDailyActions } from './useDailyActions'
import { icon } from './art'
const props = defineProps<{ landscape: boolean }>()
const { store, busy, error, feedback, reason, act, load } = useDailyActions(() => props.landscape)
onMounted(load)
const inventory = computed(() => store.run!.inventory)
const total = computed(() => Object.values(inventory.value).reduce((sum, n) => sum + n, 0))
</script>

<template>
  <section class="bag-contents" aria-label="随身物品">
    <div class="bag-plate" aria-hidden="true"></div>
    <div class="bag-list">
      <h3>日用品 <small>共 {{ total }} 件</small></h3>
      <template v-if="total">
        <ul><li v-for="(item, id) in items" :key="id" :aria-label="item.name">
          <img :src="icon(id)" alt="">
          <div><strong>{{ item.name }} <span>× {{ inventory[id] }}</span></strong><small>{{ item.effect }}</small></div>
          <button data-sfx="manual" class="primary" :disabled="busy || !!reason({kind:'use', id})" @click="act({kind:'use', id}, $event)">使用{{ item.name }}</button>
        </li></ul>
        <p class="desk-note">{{ reason({kind:'use', id: inventory.candy ? 'candy' : 'herbal_tea'}) || '每次使用一件，不耗行动点。即使效果已达上限，仍会消耗物品。' }}</p>
      </template>
      <p v-else class="bag-empty"><strong>背包里还没有日用品</strong><span>米莉斯大集市有糖果和花草茶。买下后，就能在这里使用。</span></p>
      <div ref="resultRegion"><p v-if="feedback" role="status" class="item-result">{{ feedback }}</p><p v-if="error" role="alert" class="error">{{ error }}</p></div>
      <button v-if="error" :disabled="busy" @click="load">重新读取背包</button>
    </div>
  </section>
</template>
