<script setup lang="ts">
import { ref } from 'vue'
import { TabsRoot, TabsList, TabsTrigger, TabsContent } from 'reka-ui'
import Panel from './Panel.vue'
import InventoryItems from './InventoryItems.vue'
import Wardrobe from './Wardrobe.vue'
defineProps<{ landscape: boolean }>()
const emit = defineEmits<{ copied: [id: string] }>()
const open = ref(false)
</script>

<template>
  <Panel glyph="bag" variant="backpack" title="背包" description="使用随身物品，或在衣橱试穿、更换成衣。" v-model:open="open">
    <TabsRoot class="settings-tabs" default-value="items">
      <TabsList class="settings-tablist" aria-label="背包分类">
        <TabsTrigger value="items">随身物品</TabsTrigger><TabsTrigger value="clothes">衣橱</TabsTrigger>
      </TabsList>
      <TabsContent value="items" class="desk-paper"><InventoryItems :landscape="landscape" /></TabsContent>
      <TabsContent value="clothes" class="desk-paper"><Wardrobe mode="owned" :landscape="landscape" @copied="open = false; emit('copied', $event)" /></TabsContent>
    </TabsRoot>
  </Panel>
</template>
