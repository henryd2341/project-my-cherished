<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { guideTitles, useGuidePreferences, type GuidePage } from './guide'
import { icon } from './art'
const page = defineModel<GuidePage>({ required: true })
const { notice } = useGuidePreferences()
const topics = {
  start: { glyph:'calendar', intro:'先排课，再决定怎么度过这个月。', steps:[
    ['打开「本月安排」','在主场景右侧选择本月的教育方针，点「确认本月方针」。方针一旦确认，本月就不能更改。'],
    ['排好三个位置','每个位置选一门课程或休息。课程每门 100 币，休息免费。核对总学费后再点「确认安排」。'],
    ['回到家，开始自由行动','看到「本月安排已完成」就可以关掉窗口。你还在同一个月，可以和女儿交流，也可以打开地图出门。'],
  ] },
  talk: { glyph:'talk', intro:'留一点时间，听听她今天想说什么。', steps:[
    ['在家点「与女儿交流」','完成本月安排后，选择话题就能开始。固定文本不需要配置模型；想自由输入，再选择 AI 对话。'],
    ['聊到一半也可以查指南','打开帮助不会发送正在写的话。合上指南，你会回到刚才的位置。'],
    ['先看预览，再确认结算','交流预占 1 行动点，确认结算才真正扣除，并把这段对话收入经历档案。'],
  ] },
  month: { glyph:'calendar', intro:'一个月分为月初安排和自由行动。', steps:[
    ['月初：先定方针，再排课','在「本月安排」确认教育方针，给三个位置各选课程或休息。确认后一次扣费、依次完成，不消耗行动点。'],
    ['月中：自由安排时间','关掉安排窗口，打开「地图」选择地点。移动不花行动点；具体行动的花费看按钮上的标注。'],
    ['月末：由你决定何时翻月','「本月安排」不会推进月份。「结束本月」需要再次确认，剩余行动点不会带到下个月。'],
  ] },
  records: { glyph:'history', intro:'看现在的她，或找回一起经历过的事。', steps:[
    ['成长档案：看现在','翻开「学籍」查看专业熟练度，切到「人际关系」看亲子感情和同学关系；「家庭」里有她的背景资料。'],
    ['经历档案：看经过','按月份或参与人物筛选，再点一条经历读原文。未确认结算的交流还不会出现在这里。'],
  ] },
}
const pages = ['start','talk','month','records'] as const
const heading = ref<HTMLElement>()
async function read(target: GuidePage) {
  page.value = target
  await nextTick(); heading.value?.focus({ preventScroll:true }); heading.value?.closest('.panel')?.scrollTo(0,0)
}
</script>
<template>
  <div class="guide-paper" :data-page="page">
    <div class="guide-crumb"><span>家庭手帐</span><span aria-hidden="true">／</span><button v-if="page !== 'index'" @click="read('index')">主题目录</button><span v-else>玩法指南</span></div>
    <h3 ref="heading" tabindex="-1">{{ guideTitles[page] }}</h3>
    <template v-if="page !== 'index'">
      <p class="guide-intro">{{ topics[page].intro }}</p>
      <ol class="guide-steps"><li v-for="[title, copy] in topics[page].steps" :key="title"><strong>{{ title }}</strong><p>{{ copy }}</p></li></ol>
    </template>
    <nav v-if="page === 'start' || page === 'index'" aria-label="指南主题">
      <strong v-if="page === 'start'" class="guide-index-caption">按主题查阅</strong>
      <button v-for="id in pages.filter(id => id !== page)" :key="id" @click="read(id)"><img :src="icon(topics[id].glyph)" alt=""><span>{{ guideTitles[id] }}</span><span aria-hidden="true">›</span></button>
    </nav>
    <p v-if="notice" role="status">{{ notice }}</p>
  </div>
</template>
