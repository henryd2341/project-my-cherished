import type { RunState } from '../domain/state'
import { conversationIdSchema, type ConversationId, type CompleteMessage, type InteractionDraft } from '../domain/interaction'
import { npcNames } from './rules'

export const conversations = {
  talk_parent: { title: '聊聊今天', target: 'parent', locationId: 'home', playerRole: 'parent', description: '家中的一段闲谈。' },
  talk_jocelyn: { title: '听她讲小零件', target: 'jocelyn', locationId: 'academy', playerRole: 'daughter', description: '' },
  talk_hudson: { title: '聊聊回家后的忙碌', target: 'hudson', locationId: 'academy', playerRole: 'daughter', description: '' },
  talk_berenice: { title: '不谈交换的闲聊', target: 'berenice', locationId: 'academy', playerRole: 'daughter', description: '' },
} as const satisfies Record<ConversationId, { title: string; target: 'parent' | keyof typeof npcNames; locationId: 'home' | 'academy'; playerRole: 'parent' | 'daughter'; description: string }>

type Line = [CompleteMessage['speakerId'], string]
export function fixedConversation(id: ConversationId, run: RunState): CompleteMessage[] {
  const daughter = run.profile.daughterName, parent = run.profile.parentName
  const lines: Record<ConversationId, Line[]> = {
    talk_parent: [
      ['narrator', `你在家里坐下，${daughter}把椅子挪近了一点。`],
      ['parent', '今天有什么想和我说的吗？不一定是上课的事。'],
      ['daughter', '我在想，鸟站在那么细的树枝上，为什么不会掉下来？我试着单脚站，马上就晃了。'],
      ['parent', '它们也会调整姿势。你想知道的话，可以慢慢观察，不用急着一下弄懂。'],
      ['daughter', '那你听我讲的时候，先别忙别的好不好？我才刚讲到这里呢。'],
      ['parent', '好，这一会儿我听你讲。'],
      ['daughter', '它还把头转到后面去了！我差一点也想跟着转，可是脖子转不过去。'],
      ['parent', '观察可以，别把自己扭疼了。还有呢？'],
      ['narrator', `${daughter}又比画了一遍，你听她把零零碎碎的发现说完。窗外的风轻轻掠过枝头，这段闲谈就这样慢慢收了尾。`],
    ],
    talk_jocelyn: [
      ['narrator', `学院的长椅旁，${daughter}停下脚步。乔斯琳抬起头，手指还搭在工具袋的系绳上。`],
      ['daughter', '乔斯琳，我可以在这里坐一会儿吗？'],
      ['jocelyn', '嗯……可以。只是这边放着零件，别压到它们。'],
      ['daughter', '我记得入学典礼那天，我们坐在一起。那时候我还不知道，你袋子里有这么多东西。'],
      ['jocelyn', '只是平时用的小工具。这片垫圈很薄，掉了就不太好找。'],
      ['daughter', '这么小也能派上用场？我先看看，不碰。'],
      ['jocelyn', '能的。装在这里，可以让两边别贴得太紧……不过要量过，不能随便塞进去。'],
      ['daughter', '原来不是越紧越好。我刚才还以为，把它们全拧紧就行。'],
      ['jocelyn', '我也要试过才知道。有时候只差一点点。'],
      ['narrator', `乔斯琳把垫圈收回原来的小格子，仔细系好袋口。${daughter}记下她的说法，起身向她道别。`],
    ],
    talk_hudson: [
      ['narrator', `哈德森站在学院走廊边，整理挽起的袖口。见到${daughter}，他爽快地打了个招呼。`],
      ['daughter', '哈德森，你回家以后也一直这么忙吗？'],
      ['hudson', '酒馆忙起来就搭把手。传菜、收碗，哪边缺人就先做哪边。'],
      ['daughter', '我记得入学那天你还向我问路呢。现在走廊也熟悉了吧？'],
      ['hudson', '熟悉多了。那天多亏你指路，不然我还得多转一圈。'],
      ['daughter', '可你忙的时候，不会想先玩一会儿吗？我有时候就不想把手里的东西放下。'],
      ['hudson', '会啊。不过该帮的活得先做完。早一点收拾好，之后才有空闲。'],
      ['daughter', '听起来，什么先做也要想一想。'],
      ['hudson', '对，也别一口气把什么都揽下来。家里还等着我，今天就先聊到这里。'],
      ['narrator', `${daughter}向他挥挥手。哈德森应了一声，整好袖口朝校门外走去，赶着回家搭手。`],
    ],
    talk_berenice: [
      ['narrator', `学院窗边，贝雷妮丝合上手中的书。${daughter}走近时，她的目光在来人的脸上停了一下。`],
      ['daughter', '贝雷妮丝，这里能看到院子，我能和你坐一会儿吗？'],
      ['berenice', '可以。你有什么事要找我？'],
      ['daughter', '没有特别的事，就是看见你在这里，想说几句话。和入学那天在校门口一样。'],
      ['berenice', '你每次找人说话，都不先想想要谈什么吗？'],
      ['daughter', '有时候会想，有时候见到人了才想。要是你不想聊，也可以直接告诉我。'],
      ['berenice', '我现在倒不算忙。只是如果有请求，早点讲清楚，彼此都省事。'],
      ['daughter', '那我的请求就是，在这里看看院子，顺便说几句话。这样算讲清楚了吗？'],
      ['berenice', '……算吧。至少没有绕弯子。'],
      ['narrator', `贝雷妮丝将书放在膝上。${daughter}陪她看了一会儿院子里的树影，聊了几句日常琐事后便起身告别。`],
    ],
  }
  const names = { narrator: '旁白', parent, daughter, ...npcNames }
  return lines[id].map(([speakerId, text]) => ({ id: crypto.randomUUID(), role: speakerId === conversations[id].playerRole ? 'user' : 'assistant', speakerId, speakerName: names[speakerId], text, createdAt: Date.now() }))
}
export function conversationSummary(draft: InteractionDraft) {
  const daughter = draft.messages.find(message => message.speakerId === 'daughter')!.speakerName
  const summaries: Record<ConversationId, string> = {
    talk_parent: `${daughter}与家长在家闲谈，讲起观察鸟儿的发现，也坦率地希望家长先专心听自己说完。家长听她讲完了这段小事。`,
    talk_jocelyn: `${daughter}在学院听乔斯琳介绍小垫圈的用途，自己只看不碰；讲完后乔斯琳把零件收回工具袋。`,
    talk_hudson: `${daughter}与哈德森聊起酒馆帮工和安排事情的先后，尊重了他按时回家帮忙的安排。`,
    talk_berenice: `${daughter}与贝雷妮丝在学院窗边闲谈，坦率说明只是想聊几句；两人一起看了一会儿院子。`,
  }
  return summaries[conversationIdSchema.parse(draft.activityId)]
}
