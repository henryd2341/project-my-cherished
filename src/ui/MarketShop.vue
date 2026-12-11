<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { items, locations, type ItemId } from '../content/daily'
import { icon } from './art'
import type { useDailyActions } from './useDailyActions'
import DailyReceipt from './DailyReceipt.vue'
import Panel from './Panel.vue'

const props = defineProps<{ actions: ReturnType<typeof useDailyActions> }>()
const { store, busy, error, feedback, act, reason, load } = props.actions
const selected = ref<ItemId>('candy')
const item = computed(() => items[selected.value])
const blocked = computed(() => reason({kind:'buy', id:selected.value}))
const open = ref(false)
const again = useTemplateRef<HTMLButtonElement>('again')
const goods = useTemplateRef<HTMLFieldSetElement>('goods')
function toggle(value: boolean) {
  open.value = value
  if (value) { feedback.value = ''; error.value = '' }
}
async function buy(event: MouseEvent) {
  if (await act({kind:'buy', id:selected.value}, event)) {
    await nextTick(); again.value?.focus()
  }
}
async function browse(event: MouseEvent) {
  if (event.detail > 1) return
  feedback.value = ''
  await nextTick(); goods.value?.querySelector<HTMLInputElement>('input:checked')?.focus()
}
</script>
<template>
  <Panel :open="open" @update:open="toggle" title="商店" :heading="feedback ? '购买结果' : '商店'" glyph="coin" variant="talk" description="选择日用品后确认购买，物品收入背包。" @pointer-down-outside="e => { if (feedback || busy) e.preventDefault() }">
    <DailyReceipt v-if="feedback" :place="locations.market.name" :text="feedback">
      <div class="shop-buttons"><button data-sfx="ui-cancel.ogg" @click="open=false">返回集市</button><button ref="again" class="primary" @click="browse">继续选购</button></div>
    </DailyReceipt>
    <div v-else class="market-stock">
      <div class="shop-counter"><span>{{ locations.market.name }}</span><strong><img :src="icon('coin')" alt="">持有 {{ store.run?.money }} 币</strong></div>
      <fieldset ref="goods" :disabled="busy"><legend class="sr-only">选择商品</legend>
        <label v-for="(product,id) in items" :key="id" class="shop-item">
          <input type="radio" name="market-item" :aria-label="product.name" :value="id" v-model="selected">
          <img :src="icon(id)" alt="">
          <span><b>{{ product.name }}</b><small>使用后：{{ product.effect }}</small></span>
          <span class="shop-price"><b>{{ product.price }} 币</b><small>已持有 {{ store.run?.inventory[id] }}</small></span>
        </label>
      </fieldset>
      <p v-if="blocked" role="note" aria-label="操作限制">{{ blocked }}</p>
      <p v-if="error" class="error" role="alert">{{ error }} <button :disabled="busy" @click="load">重新读取日常进度</button></p>
      <div class="shop-buttons"><small>收入背包 · 不耗行动点</small><button data-sfx="manual" class="primary" :disabled="busy || !!blocked" :aria-label="'确认购买'+item.name+' · '+item.price+' 币'" @click="buy">购买{{ item.name }} · {{ item.price }} 币</button></div>
    </div>
  </Panel>
</template>
