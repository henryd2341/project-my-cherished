import { reactive, ref } from 'vue'
import { effects, isMusic, music, type Clip, type Effect, type Music } from '../content/audio'

export type Volume = 'master' | 'music' | 'sfx' | Clip
const storageKey = 'cherished-audio-mix'
const defaults: Record<Volume, number> = {
  master: 75, music: 65, sfx: 80,
  'theme-title.ogg': 50, 'theme-opening-memory.ogg': 35,
  'location-home.ogg': 75, 'location-academy.ogg': 45, 'location-market.ogg': 45,
  'location-windmill-square.ogg': 50, 'location-riverbank.ogg': 100,
  'mood-quiet-reflection.ogg': 50, 'mood-lively-bustle.ogg': 30,
  'ui-hover.ogg': 40, 'ui-confirm.ogg': 50, 'ui-cancel.ogg': 85,
  'ui-page-turn.wav': 100, 'travel-footsteps.ogg': 100, 'action-complete.ogg': 95,
}
export const volume = reactive({ ...defaults })
export const storageNotice = ref(''), playbackNotice = ref('')
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
  for (const id of Object.keys(defaults) as Volume[]) {
    const n = saved?.[id]
    if (Number.isInteger(n) && n >= 0 && n <= 100) volume[id] = n
  }
} catch { /* The mixer still works without saved preferences. */ }
export function setVolume(id: Volume, value: number) {
  if (!Number.isFinite(value)) return
  volume[id] = Math.max(0, Math.min(100, Math.round(value)))
  for (const [file, node] of gains) node.gain.value = level(file)
  try { localStorage.setItem(storageKey, JSON.stringify(volume)); storageNotice.value = '' }
  catch { storageNotice.value = '本机未能保存音量；本次调整仍然有效。' }
}

let context: AudioContext | undefined
const gains = new Map<Clip, GainNode>()
const level = (id: Clip) => volume.master * volume[isMusic(id) ? 'music' : 'sfx'] * volume[id] / 1_000_000
function gain(id: Clip) {
  let node = gains.get(id)
  if (!node) {
    node = context!.createGain(); node.gain.value = level(id)
    node.connect(context!.destination); gains.set(id, node)
  }
  return node
}
let scene: Music = 'theme-title.ogg'
export const preview = ref<Clip>()
type Deck = { el: HTMLAudioElement; fade: GainNode; id?: Music }
let background: Deck | undefined, audition: Deck | undefined
let sceneTimer: number | undefined
let firstMusic = true
function deck(): Deck {
  const el = new Audio(); el.loop = true; el.preload = 'none'
  const fade = context!.createGain()
  context!.createMediaElementSource(el).connect(fade)
  return { el, fade }
}
function fadeTo(player: Deck, value: number, from = player.fade.gain.value, seconds = .15) {
  const now = context!.currentTime, gain = player.fade.gain
  gain.cancelScheduledValues(now); gain.setValueAtTime(from, now)
  gain.linearRampToValueAtTime(value, now + seconds)
}
function playMusic(player: Deck, id: Music) {
  if (player.id !== id) {
    player.fade.disconnect(); player.fade.connect(gain(id))
    player.id = id; player.el.src = new URL(`../assets/audio/bgm/${id}`, import.meta.url).href
    player.fade.gain.cancelScheduledValues(0)
    player.fade.gain.value = 0
    player.el.onplaying = () => {
      if (player.el.paused) return
      player.el.onplaying = null
      fadeTo(player, 1, 0, firstMusic ? 1.2 : .15)
      firstMusic = false
    }
  }
  if (player.el.paused) void player.el.play().catch((err: DOMException) => {
    if (err.name === 'AbortError' || err.name === 'NotAllowedError' || player.id !== id) return
    playbackNotice.value = `无法播放「${music[id][0]}」。`
    if (player === audition && preview.value === id) stopPreview()
  })
}
function syncMusic() {
  if (!context) return
  if (document.hidden) { background?.el.pause(); audition?.el.pause(); return }
  const id = preview.value
  if (id && isMusic(id)) {
    background?.el.pause(); playMusic(audition ??= deck(), id)
  } else {
    audition?.el.pause()
    if (sceneTimer === undefined) playMusic(background ??= deck(), scene)
  }
}
export function setSceneMusic(id: Music) {
  if (scene === id) return
  scene = id
  window.clearTimeout(sceneTimer); sceneTimer = undefined
  if (background && !background.el.paused && background.id !== id && !document.hidden) {
    fadeTo(background, 0)
    sceneTimer = window.setTimeout(() => { sceneTimer = undefined; syncMusic() }, 160)
  } else {
    if (background && !background.el.onplaying) fadeTo(background, 1)
    syncMusic()
  }
}

const buffers = new Map<Effect, Promise<AudioBuffer>>()
function buffer(id: Effect, ctx: AudioContext) {
  let loading = buffers.get(id)
  if (!loading) {
    loading = fetch(new URL(`../assets/audio/sfx/${id}`, import.meta.url)).then(async response => {
      if (!response.ok) throw new Error('audio file unavailable')
      return ctx.decodeAudioData(await response.arrayBuffer())
    }).catch(error => { buffers.delete(id); throw error })
    buffers.set(id, loading)
  }
  return loading
}
let cue = 0, sound: AudioBufferSourceNode | undefined
let activeCue: Effect | undefined
export async function playEffect(id: Effect, sample = false) {
  if (!sample && id === 'ui-hover.ogg' && activeCue) return
  if (!sample && preview.value && !isMusic(preview.value)) stopPreview()
  const ctx = context
  if (!ctx || document.hidden || (!sample && level(id) === 0)) return
  const turn = ++cue
  activeCue = id
  try {
    const data = await buffer(id, ctx)
    if (turn !== cue || document.hidden) return
    sound?.stop()
    const node = ctx.createBufferSource()
    sound = node; node.buffer = data; node.connect(gain(id))
    node.onended = () => {
      node.disconnect()
      if (turn === cue) activeCue = undefined
      if (sound === node) { sound = undefined; if (sample && preview.value === id) preview.value = undefined }
    }
    node.start()
  } catch {
    if (turn !== cue) return
    activeCue = undefined
    playbackNotice.value = `无法播放「${effects[id][0]}」。`
    if (sample) stopPreview()
  }
}
export function stopPreview() {
  if (!preview.value) return
  if (!isMusic(preview.value)) { ++cue; activeCue = undefined; sound?.stop() }
  preview.value = undefined
  if (audition) { audition.el.pause(); audition.el.currentTime = 0 }
  syncMusic()
}
export function togglePreview(id: Clip) {
  if (!context) return
  if (preview.value === id) { stopPreview(); return }
  if (preview.value && !(isMusic(preview.value) && isMusic(id))) stopPreview()
  playbackNotice.value = ''; preview.value = id
  if (isMusic(id)) syncMusic()
  else void playEffect(id, true)
}

export function mountAudio() {
  function startAudio() {
    if (document.hidden) return
    if (!context) {
      try { context = new AudioContext() }
      catch { playbackNotice.value = '当前浏览器无法启用游戏音频。'; return }
    }
    if (context.state !== 'running') void context.resume().catch(() => {})
    syncMusic()
  }
  const target = (e: Event) => e.target instanceof Element ? e.target.closest<HTMLElement>('button,summary') : null
  function hover(e: PointerEvent) {
    const button = target(e)
    if (context?.state !== 'running' || !button || e.pointerType === 'touch' || button.matches(':disabled,[aria-disabled=true],[data-preview]') ||
        (e.relatedTarget instanceof Node && button.contains(e.relatedTarget)) || preview.value) return
    void playEffect('ui-hover.ogg')
  }
  function click(e: MouseEvent) {
    const button = target(e)
    if (!button || button.matches(':disabled,[aria-disabled=true],[data-preview]') || button.dataset.sfx === 'manual') return
    const sfx = button.dataset.sfx
    void playEffect(sfx && Object.hasOwn(effects, sfx) ? sfx as Effect : 'ui-confirm.ogg')
  }
  function visibility() {
    if (document.hidden) { ++cue; activeCue = undefined; sound?.stop(); stopPreview(); syncMusic() }
    else startAudio()
  }
  const controller = new AbortController()
  const options = { capture:true, signal:controller.signal }
  for (const event of ['pointerdown', 'keydown', 'click']) document.addEventListener(event, startAudio, options)
  document.addEventListener('click', click, options); document.addEventListener('pointerover', hover, options)
  document.addEventListener('visibilitychange', visibility, options)
  startAudio()
  return () => {
    controller.abort(); ++cue; activeCue = undefined; sound?.stop(); preview.value = undefined
    window.clearTimeout(sceneTimer); sceneTimer = undefined
    background?.el.pause(); audition?.el.pause(); background = audition = undefined
    if (context) void context.close()
    context = undefined; firstMusic = true; gains.clear(); buffers.clear()
  }
}
