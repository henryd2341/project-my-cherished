<script setup lang="ts">
import { ref } from 'vue'
import { defaultShortcut, helpChord, useGuidePreferences } from './guide'
const { shortcut, notice } = useGuidePreferences()
const recording = ref(false), hint = ref('')
function save(value: string) {
  shortcut.value = value; recording.value = false; hint.value = value ? '快捷键已更新。' : '已清除，仍可点击玩法指南。'
}
function record(event: KeyboardEvent) {
  if (!recording.value) return
  if (event.key === 'Tab') { recording.value = false; return }
  event.stopPropagation(); event.preventDefault()
  if (event.key === 'Escape') { recording.value = false; hint.value = '已取消修改。'; return }
  if (event.repeat || ['Control','Shift','Alt','Meta'].includes(event.key)) return
  const chord = helpChord(event)
  if (chord) save(chord)
  else hint.value = '请使用带 Ctrl、Alt 或 ⌘ 的组合键，并避开输入和常用编辑键。'
}
</script>
<template>
  <section class="shortcut-settings" aria-label="快捷键设置">
    <h3>快捷键设置</h3>
    <div class="binding-line"><strong>教程与帮助</strong><kbd>{{ shortcut || '未绑定' }}</kbd>
      <button type="button" @click="recording = true; hint = ''" @keydown="record" @blur="recording = false">{{ recording ? '请按组合键…' : '更改' }}</button>
      <button type="button" :disabled="!shortcut" @click="save('')">清除</button>
      <button type="button" :disabled="shortcut === defaultShortcut" @click="save(defaultShortcut)">恢复默认</button>
    </div>
    <p v-if="recording || hint || notice" role="status">{{ notice || hint || '按下新的组合键，Esc 取消。' }}</p>
  </section>
</template>
<style scoped>
.shortcut-settings {max-width:54rem;margin:1.5em auto 0;color:#452e35}
.binding-line {display:flex;align-items:center;flex-wrap:wrap;gap:.45em .65em}
kbd {margin-right:auto;padding:.15em .55em;background:#fff6e5;border:1px solid #bba07b;border-bottom-width:3px;white-space:nowrap}
</style>
