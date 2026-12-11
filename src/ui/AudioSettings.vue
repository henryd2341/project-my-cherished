<script setup lang="ts">
import { onUnmounted, reactive } from 'vue'
import { effects, music, type Clip } from '../content/audio'
import { playbackNotice, preview, stopPreview, storageNotice, togglePreview } from './audio'
import VolumeFader from './VolumeFader.vue'

const groups = [
  { key:'music', label:'音乐音量', count:Object.keys(music).length+' 首', files:music },
  { key:'sfx', label:'音效音量', count:Object.keys(effects).length+' 项', files:effects },
] as const
const open = reactive({ music:false, sfx:false })
function toggle(group: typeof groups[number]) {
  open[group.key] = !open[group.key]
  if (!open[group.key] && preview.value && preview.value in group.files) stopPreview()
}
onUnmounted(stopPreview)
</script>

<template>
  <section class="mixer" aria-labelledby="volume-heading">
    <div class="mixer-heading"><h3 id="volume-heading">音量设置</h3><small>即时生效 · 本机保存</small></div>
    <div class="mix-line mix-master">
      <strong>主音量</strong>
      <VolumeFader channel="master" label="主音量" />
    </div>
    <div v-for="group in groups" :key="group.key" class="mix-group">
      <div class="mix-line">
        <button class="mix-disclosure" :aria-expanded="open[group.key]" :aria-controls="'mix-'+group.key" @click="toggle(group)">
          <i aria-hidden="true"></i>{{ group.label }} <small>{{ group.count }}</small>
        </button>
        <VolumeFader :channel="group.key" :label="group.label" />
      </div>
      <ul :id="'mix-'+group.key" v-show="open[group.key]" class="mix-tracks" :aria-label="group.label+'明细'">
        <li v-for="(item, file) in group.files" :key="file" class="mix-line">
          <div class="mix-track">
            <button type="button" class="mix-preview" data-preview :aria-pressed="preview === file"
              :aria-label="(preview === file ? '停止试听' : '试听')+'：'+item[0]" @click="togglePreview(file as Clip)">
              <i aria-hidden="true"></i>
            </button>
            <div><strong>{{ item[0] }}</strong><small v-if="item.length > 1">{{ item[1] }}</small></div>
          </div>
          <VolumeFader :channel="file as Clip" :label="item[0]+'音量'" />
        </li>
      </ul>
    </div>
    <p v-if="storageNotice || playbackNotice" role="status">{{ storageNotice }} {{ playbackNotice }}</p>
  </section>
</template>

<style>
.mixer {max-width:54rem; margin:0 auto; color:#452e35}
.mixer-heading {display:flex; justify-content:space-between; align-items:baseline; gap:1em; padding-bottom:.35em; border-bottom:1px solid #af8c63}
.desk-paper .mixer-heading h3 {margin:0; padding:0; border:0}
.mixer-heading small {font-size:.78em; white-space:nowrap}
.mix-line {display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.1fr); gap:1em; align-items:center; padding:.6em .65em}
.mix-master {margin:.7em 0 .3em; background:#cfa46a24; border-block:3px double #bc9b70}
.mix-master>strong {padding-left:1.1em}
.mix-group {border-bottom:1px solid #c6a981}
.desk-paper .mix-disclosure {display:flex; align-items:center; gap:.5em; justify-self:start; border:0; background:none; color:inherit; padding:.2em 0}
.mix-disclosure i {width:.48em; height:.48em; border:solid #845e40; border-width:0 2px 2px 0; transform:rotate(-45deg); margin:0 .22em 0 .12em}
.mix-disclosure[aria-expanded=true] i {transform:rotate(45deg)}
.mix-disclosure small {font-weight:400; font-size:.77em}
.mix-tracks {margin:0 0 .65em .8em; padding:0; list-style:none; border-left:2px solid #bca077; background:#fff8eb40}
.mix-tracks .mix-line {padding:.4em .65em; border-top:1px solid #cab29785}
.mix-track {display:flex; align-items:center; gap:.6em; min-width:0}
.mix-track strong,.mix-track small {display:block}
.mix-track strong {font-size:.92em}.mix-track small {font-size:.76em}
.desk-paper .mix-preview {flex:none; padding:0; width:2.2em; min-height:2.2em; font-size:.86em; color:#59404a}
.desk-paper .mix-preview[aria-pressed=true] {background:#334d7c; color:#ffe6b2}
.mix-preview i {display:inline-block; width:0; height:0; border:solid transparent; border-width:6px 0 6px 9px; border-left-color:currentColor}
.mix-preview[aria-pressed=true] i {width:10px; height:10px; border:0; background:currentColor}
.volume-fader {display:grid; grid-template-columns:minmax(0,1fr) 3.1em; gap:.75em; align-items:center}
.volume-fader>span {text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; color:#354768}
.desk-paper .volume-fader>span small {display:inline; margin-left:.1em; color:inherit}
.desk-paper .volume-fader input[type=range] {appearance:none; width:100%; min-height:40px; margin:0; padding:0; cursor:pointer; background:transparent; border:0; accent-color:#385482}
.volume-fader input::-webkit-slider-runnable-track {height:7px; border:1px solid #967650; background:linear-gradient(to right,#415d86 var(--fill),#decaac var(--fill))}
.volume-fader input::-moz-range-track {height:5px; border:1px solid #967650; background:linear-gradient(to right,#415d86 var(--fill),#decaac var(--fill))}
.volume-fader input::-webkit-slider-thumb {appearance:none; width:13px; height:21px; margin-top:-8px; border:3px double #97734b; border-radius:2px; background:#f7e5bd}
.volume-fader input::-moz-range-thumb {width:9px; height:17px; border:3px double #97734b; border-radius:2px; background:#f7e5bd}
@media(max-width:620px) {
  .mix-line {grid-template-columns:minmax(0,.94fr) minmax(0,1.1fr); gap:.35em; padding-inline:.15em}
  .mix-tracks .mix-line {grid-template-columns:1fr; gap:0; padding:.4em .6em}
  .mix-tracks .volume-fader {margin-left:2.4em}.volume-fader {gap:.3em; grid-template-columns:minmax(0,1fr) 2.75em}
}
@media(forced-colors:active) {.desk-paper .volume-fader input[type=range] {appearance:auto}}
</style>
