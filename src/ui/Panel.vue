<script setup lang="ts">
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, DialogTrigger } from 'reka-ui'
import { playEffect } from './audio'
import { icon } from './art'
import GuideButton from './GuideButton.vue'
import type { GuidePage } from './guide'
defineProps<{ title: string; heading?: string; description: string; glyph?: string; label?: string; compact?: boolean; withoutTrigger?: boolean; disabledReason?: string; guidePage?: GuidePage; variant?: 'journey'|'schedule'|'talk'|'schoolbook'|'ledger'|'savebox'|'preferences'|'backpack'|'boutique'|'guide' }>()
const emit = defineEmits<{ openAutoFocus: [event: Event]; closeAutoFocus: [event: Event]; pointerDownOutside: [event: Event] }>()
const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogTrigger v-if="!withoutTrigger" :disabled="!!disabledReason" :aria-label="label && !title.includes(label) ? label + ' · ' + title : title" :title="disabledReason || title" :class="{'rail-small':compact}"><img v-if="glyph" class="command-icon" :src="icon(glyph)" alt=""><slot name="trigger">{{ label ?? title }}</slot></DialogTrigger>
    <DialogPortal>
      <DialogOverlay class="overlay" :class="{ 'guide-overlay': variant === 'guide' }" />
      <DialogContent @escape-key-down="playEffect('ui-cancel.ogg')" @pointer-down-outside="emit('pointerDownOutside', $event)" @open-auto-focus="emit('openAutoFocus', $event)" @close-auto-focus="emit('closeAutoFocus', $event)" class="panel" :data-guide-page="guidePage" :class="[variant, {ledger: variant === 'savebox' || variant === 'preferences' || variant === 'backpack' || variant === 'boutique'}]">
        <header class="panel-heading"><DialogTitle>{{ heading ?? title }}</DialogTitle><GuideButton v-if="variant !== 'guide'" :page="guidePage" /><DialogClose class="panel-close" data-sfx="ui-cancel.ogg" aria-label="关闭">×</DialogClose></header>
        <DialogDescription :class="variant ? 'sr-only' : 'muted'">{{ description }}</DialogDescription>
        <slot />
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
