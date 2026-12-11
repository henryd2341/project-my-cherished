import type { DeepReadonly } from 'vue'
import type { CompleteMessage, ToolTrace } from '../domain/interaction'

type Speaker = CompleteMessage['speakerId']
export type Partner = { id: Exclude<Speaker, 'narrator'>; name: string }
export type TalkMessage = DeepReadonly<Pick<CompleteMessage, 'id' | 'speakerId' | 'speakerName' | 'text' | 'toolTrace'>>
type Row = { key: string; speaker: Speaker; name: string; lines: string[]; traces: DeepReadonly<ToolTrace>[] }

// Replies stay verbatim in the save. Only an explicit speaker label may turn AI prose into dialogue.
export function talkRows(messages: readonly TalkMessage[], partners: readonly Partner[], ai: boolean) {
  const rows: Row[] = []
  const labels = partners.flatMap(person => {
    const names = person.id === 'daughter' || person.id === 'parent' ? [person.name] : [person.name, person.name.split('·')[0]!]
    return names.flatMap(name => ['：', ':'].map(colon => ({prefix:name+colon, person})))
  })
  for (const m of messages) {
    const start = rows.length
    const add = (speaker: Speaker, name: string, text: string) => {
      if (rows.at(-1)?.speaker === speaker && (speaker === 'narrator' || rows.length > start)) rows.at(-1)!.lines.push(text)
      else rows.push({ key: m.id + ':' + rows.length, speaker, name, lines: [text], traces: [] })
    }
    if (!ai) add(m.speakerId, m.speakerName, m.text)
    else for (const line of m.text.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
      const label = m.speakerId === 'narrator' && labels.find(({prefix}) => line.startsWith(prefix) && line.length > prefix.length)
      if (label) add(label.person.id, label.person.name, line.slice(label.prefix.length).trimStart())
      else if (/^旁白[：:]\s*\S/.test(line)) add('narrator', '旁白', line.slice(3).trimStart())
      else add(m.speakerId, m.speakerName, line)
    }
    if (m.toolTrace) rows.at(-1)?.traces.push(m.toolTrace)
  }
  return rows
}
