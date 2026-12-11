import { provide, ref, watch, type InjectionKey, type Ref } from 'vue'
import { createGlobalState, useEventListener, useLocalStorage } from '@vueuse/core'

export const guideTitles = { start: '第一月从哪里开始', talk: '和女儿相处', month: '安排一个月', records: '查看成长与经历', index: '主题目录' } as const
export type GuidePage = keyof typeof guideTitles
export const openGuideKey: InjectionKey<(page: GuidePage, origin: HTMLElement | null) => void> = Symbol('openGuide')
export const defaultShortcut = 'Ctrl+Shift+H'
export const useGuidePreferences = createGlobalState(() => {
  const notice = ref('')
  const options = { writeDefaults: false, onError: () => { notice.value = '本机未能保存指南偏好，当前页面仍可使用。' } }
  const shortcut = useLocalStorage<string>('cherished-guide-shortcut', defaultShortcut, options)
  const seen = useLocalStorage('cherished-guide-seen', false, options)
  return { shortcut, seen, notice }
})

export function helpChord(e: KeyboardEvent): string | undefined {
  if (e.isComposing || e.keyCode === 229 || e.getModifierState('AltGraph') || !(e.ctrlKey || e.altKey || e.metaKey)) return
  const key = e.key.length === 1 ? e.key.toUpperCase() : e.key
  if (/^(Control|Alt|Meta|Shift|AltGraph|Dead|Process|Unidentified|CapsLock|Escape|Tab|Enter| |Backspace|Delete|Insert|Home|End|Arrow.*)$/.test(key)) return
  if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[ACVXYZ]$/.test(key)) return
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.metaKey && '⌘', e.shiftKey && 'Shift', key].filter(Boolean).join('+')
}

export function useGameGuide(scene: Ref<HTMLElement | undefined>, landscape: Ref<boolean>, firstMonthPending: () => boolean) {
  const { seen, shortcut } = useGuidePreferences()
  const page = ref<GuidePage>('start'), open = ref(false)
  let returnTo: HTMLElement | null = null
  function show(target: GuidePage, origin: HTMLElement | null) {
    if (!scene.value || open.value) return
    returnTo = origin; page.value = target; open.value = true
  }
  provide(openGuideKey, show)
  watch([scene, landscape], ([el, playable]) => {
    if (el && playable && !seen.value) show(firstMonthPending() ? 'start' : 'index', el)
  }, { flush: 'post' })
  useEventListener('keydown', e => {
    if (!scene.value || e.defaultPrevented || !shortcut.value || helpChord(e) !== shortcut.value) return
    e.preventDefault()
    if (e.repeat || open.value) return
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null
    // A control that disables itself (e.g. Restore default) can leave focus on the body.
    const panel = Array.from(document.querySelectorAll<HTMLElement>('.panel[data-state="open"]:not([aria-hidden="true"])')).at(-1)
    const topic = panel?.dataset.guidePage
    show(topic && Object.hasOwn(guideTitles, topic) ? topic as GuidePage : panel ? 'index' : 'start',
      panel && !panel.contains(origin) ? panel.querySelector('.guide-button') : origin)
  })
  function restoreFocus(event: Event) {
    event.preventDefault()
    const target = returnTo?.isConnected && returnTo !== document.body ? returnTo : scene.value
    target?.focus({ preventScroll: true }); returnTo = null
  }
  return { page, open, seen, restoreFocus }
}
