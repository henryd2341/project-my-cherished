<script setup lang="ts">
import { computed, ref, type DeepReadonly } from 'vue'
import type { RunState } from '../domain/state'
import { courses, type CourseId } from '../content/courses'
import { abilities, adoption, dispositions, grade, jobs, npcNames, relationshipGrade, specialties } from '../content/rules'
import { icon, portrait } from './art'

defineProps<{ run: DeepReadonly<RunState>; outfit?: string }>()
const chapters = ['学籍', '人际关系', '家庭'] as const
const chapter = ref<typeof chapters[number]>('学籍')
const ids = Object.keys(courses) as CourseId[]
const groups = [...new Set(ids.map(id => courses[id].group))]
const group = ref<typeof groups[number]>('武术')
const subjects = computed(() => ids.filter(id => courses[id].group === group.value))
const subjectSlot = {
  sword:4, archery:5, unarmed:6, willpower:7,
  mathematics:8, magic:9, science:10, law:11,
  literature:12, music:13, painting:14, sculpture:15,
  faith:16, social:17, housework:18, beauty:19,
} satisfies Record<CourseId,number>
</script>
<template>
  <div class="growth-book">
    <div class="book-spread">
      <section class="book-leaf identity-leaf" aria-label="学生资料" tabindex="0">
        <div class="student-id">
          <img class="student-portrait" :src="portrait('daughter')" :alt="run.profile.daughterName + '的头像'">
          <div><h3>{{ run.profile.daughterName }}</h3><strong>10 岁</strong><p>皇家学院<br>初级一年级</p></div>
        </div>
        <dl class="ability-table">
          <div v-for="(label,id,i) in abilities" :key="id"><dt><i class="school-icon" :style="{ '--slot': i }"></i>{{ label }}</dt><dd><span class="rank-label">{{ grade('ability', run.daughter.abilities[id]) }}</span><b>{{ run.daughter.abilities[id] }}</b></dd></div>
        </dl>
        <dl class="vitals"><div v-for="(label,id) in { mood:'心情', stress:'压力', ...dispositions }" :key="id">
          <dt><img :src="icon(id)" alt="">{{ label }}</dt>
          <dd><b>{{ run.daughter[id] }}</b><small>{{ grade(id, run.daughter[id]) }}</small></dd>
        </div></dl>
      </section>
      <section :key="chapter" class="book-leaf details-leaf" :aria-label="chapter" tabindex="0">
        <h3 class="leaf-title">{{ chapter === '学籍' ? '专业熟练度' : chapter }}</h3>
        <template v-if="chapter === '学籍'">
          <div class="subject-tabs" role="group" aria-label="专业分类"><button v-for="g in groups" :key="g" :aria-pressed="group === g" @click="group = g">{{ g }}</button></div>
          <dl class="subject-table"><div v-for="id in subjects" :key="id"><dt><i class="school-icon" aria-hidden="true" :style="{ '--slot': subjectSlot[id] }"></i>{{ specialties[id] }}</dt><dd><b>{{ run.daughter.specialties[id] }}</b><span class="rank-label">{{ grade('specialty', run.daughter.specialties[id]) }}</span></dd></div></dl>
        </template>
        <dl v-else-if="chapter === '人际关系'" class="relationship-list">
          <div><dt>亲子感情 · {{ run.profile.parentName }}</dt><dd>{{ run.daughter.parentBond }} · {{ relationshipGrade(run.daughter.parentBond,true) }}<p v-if="run.daughter.parentBondNotes">{{ run.daughter.parentBondNotes }}</p></dd></div>
          <div v-for="(name,id) in npcNames" :key="id"><dt><img :src="portrait(id)" alt="">{{ name }}</dt><dd>{{ run.relationships[id].affection }} · {{ relationshipGrade(run.relationships[id].affection) }}<p v-if="run.relationships[id].notes">{{ run.relationships[id].notes }}</p></dd></div>
        </dl>
        <dl v-else class="family-notes">
          <dt>{{ run.profile.parentRole === 'father' ? '父亲' : '母亲' }} · {{ run.profile.parentName }} · {{ jobs[run.profile.jobId].name }}</dt><dd>{{ run.profile.familyLife || '未补充家庭生活描述。' }}</dd>
          <dt>收养经过</dt><dd>{{ adoption }}</dd><dt>女儿的性格</dt><dd>{{ run.daughter.personality }}</dd>
          <dt>正在穿着</dt><dd>{{ outfit ?? '正在读取成衣…' }}</dd>
        </dl>
      </section>
    </div>
    <nav class="bookmarks" aria-label="档案分册"><button v-for="item in chapters" :key="item" :aria-pressed="chapter === item" @click="chapter = item">{{ item }}</button></nav>
  </div>
</template>
