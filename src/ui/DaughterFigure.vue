<script setup lang="ts">
import {ref,watchEffect} from 'vue'
import type {GarmentDesign} from '../domain/garment'
import type {PartId} from '../content/wardrobe/pose'
import {partAt,renderFigure,type Expression,type FigureView} from '../content/wardrobe/pixelArt'
const props=withDefaults(defineProps<{design:GarmentDesign;name?:string;expression?:Expression;selectable?:boolean;view?:FigureView}>(),{name:'梅芙',expression:'happy',view:'full'})
const emit=defineEmits<{pick:[part:PartId]}>()
const canvas=ref<HTMLCanvasElement>()
watchEffect(()=>{if(canvas.value)renderFigure(canvas.value,props.design,props.expression,props.view)},{flush:'post'})
function pick(event:MouseEvent){
  if(!props.selectable||!canvas.value)return
  const rect=canvas.value.getBoundingClientRect(),scale=Math.min(rect.width/128,rect.height/256)
  const x=Math.floor((event.clientX-rect.left-(rect.width-128*scale)/2)/scale),y=Math.floor((event.clientY-rect.top-(rect.height-256*scale)/2)/scale)
  const id=partAt(props.design,x,y);if(id)emit('pick',id)
}
</script>
<template>
  <div class="daughter-figure" role="img" :aria-label="`${name}，${design.name}，${{happy:'微笑',calm:'安静',laugh:'大笑'}[expression]}`">
    <canvas ref="canvas" width="128" height="256" aria-hidden="true" @click="pick"></canvas>
  </div>
</template>
<style scoped>
.daughter-figure{display:block;height:100%;aspect-ratio:1/2;max-width:100%;min-width:0}.daughter-figure canvas{display:block;width:100%;height:100%;object-fit:contain;image-rendering:pixelated}
</style>
