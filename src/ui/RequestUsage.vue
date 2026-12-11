<script setup lang="ts">
import { latestReading as reading } from '../ai/tokenMeter'
</script>
<template>
  <details v-if="reading" class="request-usage">
    <summary>最近一次模型请求 · {{ reading.phase === 'sending' ? (reading.estimated == null ? '正在发送' : '预计输入 ' + reading.estimated + ' tokens') : (reading.actual == null ? '服务商未提供输入用量' : '实报输入 ' + reading.actual + ' tokens') }}</summary>
    <p>{{ reading.model }}<template v-if="reading.estimated != null"> · 预计 {{ reading.estimated }} tokens（<template v-if="reading.calibrated">基线 {{ reading.baseline }} × {{ reading.coefficient?.toFixed(3) }}，据此前 {{ reading.samples }} 次实报</template><template v-else>本地基线，未校准</template>）</template></p>
    <p v-if="reading.phase === 'done'">服务商实报：输入 {{ reading.actual ?? '未提供' }} · 输出 {{ reading.output ?? '未提供' }} tokens</p>
    <p v-if="reading.warning">{{ reading.warning }}</p>
  </details>
</template>
