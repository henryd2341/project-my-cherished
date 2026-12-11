import type { RunState } from '../domain/state'
import type { ActivityId, CompleteMessage } from '../domain/interaction'
import type { EventChoice, EventNodeId, EventOutcome, EventProgress } from '../domain/events'
import { chainDefinitions, type ChainId } from '../domain/events'
import { npcNames } from './rules'
import { exchangeActivities, exchangeOpening, exchangeOptions } from './bookExchange'

export const eventActivities = {
  ...exchangeActivities,
  event_a1: { title: '她把工具袋挪开了一点', chainId: 'windmill', participantIds: ['daughter','jocelyn'], locationId: 'academy', playerRole: 'daughter', description: '乔斯琳的小风车停在半圈。怎样参与，由你决定。' },
  event_a2: { title: '只给谁看', chainId: 'windmill', participantIds: ['daughter','jocelyn'], locationId: 'academy', playerRole: 'daughter', description: '延续上一次的经过，商量下一次去哪试转、给谁看。' },
  event_a3: { title: '不用每次都转满一圈', chainId: 'windmill', participantIds: ['daughter','jocelyn'], locationId: 'academy', playerRole: 'daughter', description: '按约定的地点与方式见面，一起决定小风车的去留与调校。' },
} as const
export const isEventActivity = (id: ActivityId): id is EventNodeId => id in eventActivities
export const eventPremises: Record<EventNodeId, string> = {
  event_a1: '乔斯琳在学院修桌面小风车，叶轮停在半圈，她提醒先别拆。女儿可选择观察扶稳、倾听或擅自拆动；技术判断由乔斯琳完成，问题是小轴摩擦，本次暂未修好。记录实际参与方式与是否损伤。',
  event_a2: '乔斯琳带来调过但偶有停顿的小风车；若前次造成损伤，先回应损伤与不安，否则按前情继续。商量下次在学院私下或广场安静角落试转的地点与分享范围，需征得乔斯琳同意；强求围观可导致分歧退出。',
  event_a3: '按已确认地点与分享约定赴会。可将风车调成缓慢稳定或保留偶尔停顿；记录玩具状态与是否守约，违约会造成关系受挫。小风车仍由乔斯琳保管。',
  event_b1: '哈德森抱来一捆旧书，想周末去风车广场摆摊换书，但三点必须回酒馆帮工；贝雷妮丝则盯着别让书页吃亏。三人定好散场时间、分工和换书方式。',
  event_b2: '风车广场旧书摊前，小男孩抱来缺了封底的薄画册，想换高年级男生的精装厚书；同时快到哈德森回酒馆的时间。记录换书处理方式和是否按时放哈德森走。',
  event_b3: '周一早晨在学院石阶旁吃早点，听取哈德森与贝雷妮丝对摆摊的看法。保留上回留下的不满，两人可答应继续、再考虑或不再一起摆摊。',
}
export function nextEvent(run: EventProgress, id: ChainId = 'windmill'): EventNodeId | undefined {
  const chain=run.chains[id]
  return chain.status==='available'||chain.status==='active' ? chainDefinitions[id].nodes[chain.submitted.length] : undefined
}
export function eventGate(run: EventProgress, id: EventNodeId) {
  const chainId=eventActivities[id].chainId, chain=run.chains[chainId]
  if(chain.status==='exited')return '这条事件链已经退出，仍可进行普通交流。'
  if(chain.status==='completed')return '这条事件链已阶段结束，仍可进行普通交流。'
  if(nextEvent(run,chainId)!==id)return '请先完成前一个节点，不能跳过或重复节点。'
  const last=chain.submitted.at(-1)
  return last && run.monthIndex<=last.monthIndex ? '这次约定最早下个月继续；本月仍可普通交流。' : ''
}
export function eventLocation(run: EventProgress, id: EventNodeId): 'academy'|'windmill_square' {
  if(id!=='event_a3')return eventActivities[id].locationId
  const agreement=run.chains.windmill.submitted.find(row=>row.nodeId==='event_a2')?.outcome
  if(agreement?.nodeId!=='event_a2'||!agreement.consent||!agreement.location)throw new Error('下一次见面缺少已确认的双方约定。')
  return agreement.location
}
export type Line=[CompleteMessage['speakerId'],string]
export type EventOption={ id:EventChoice; label:string; lines:Line[]; relationshipDeltas:Partial<Record<keyof RunState['relationships'],-5|0|5|10>>; outcome:EventOutcome; summary:string }
export function eventMessages(lines:Line[],run:Pick<RunState,'profile'>):CompleteMessage[]{
  return lines.map(([speakerId,text])=>({id:crypto.randomUUID(),role:speakerId==='daughter'?'user':'assistant',speakerId,speakerName:speakerId==='daughter'?run.profile.daughterName:speakerId==='narrator'?'旁白':speakerId==='parent'?run.profile.parentName:npcNames[speakerId],text,createdAt:Date.now()}))
}
export function eventOpening(run:EventProgress,id:EventNodeId):Line[]{
  if(id==='event_b1'||id==='event_b2'||id==='event_b3')return exchangeOpening(run,id)
  if(id==='event_a1')return [
    ['narrator','学院安静的角落里，乔斯琳正扶着一架桌面魔导小风车。细小的叶轮转到半圈，就像碰到什么似的停住了。'],
    ['jocelyn','又是这里……刚才明明已经松开一点了。'],
    ['daughter','你在修这个？我能坐在旁边吗？'],
    ['narrator','她认出你，犹豫了一下，把工具袋挪开一点，留出身边的位置。'],
    ['jocelyn','可以。只是先别拆它，好吗？里面的零件很小，我想先找出卡住的地方。'],
    ['daughter','那你说说看。我要是帮忙，该扶哪里？'],
  ]
  if(id==='event_a2'){
    const previous=run.chains.windmill.submitted[0]!.outcome
    if(previous.nodeId!=='event_a1')throw new Error('缺少第一节点经过')
    return [
      ['narrator','这次再见面时，乔斯琳又把小风车带到学院的安静角落。叶轮这次能转过半圈，只是偶尔还会停顿。'],
      ['jocelyn',previous.damaged?'上次你没有问我就拆开了它……松掉的地方我重新固定了。今天要动哪里，先和我说，好吗？':previous.participation==='listen'?'上次你听我讲了那么久。我后来试着调整了小轴，你想看看吗？':'上次你帮我盯着那个位置，我后来又慢慢调了小轴。现在比以前好一点。'],
      ['daughter',previous.damaged?'我记得你说过不要拆。这次我都听你的，你说怎么试？':'那先在这里试试吧，慢慢来。'],
      ['narrator','她扶好底座，让叶轮转了一会儿。小轴的摩擦比上次轻，仍不是每一次都顺畅。'],
      ['jocelyn','下次……可以再一起看看。但我不想让一群人围着，也不想被催着一定修好。'],
      ['daughter','那咱们找个合适的地方，叫谁来看也先说好。'],
    ]
  }
  const location=eventLocation(run,id),privateMeeting=location==='academy'
  const first=run.chains.windmill.submitted[0]?.outcome
  return [
    ['narrator',privateMeeting?'你按约定来到学院的安静角落，乔斯琳已经带着小风车等在那里。':'你来到约好的河畔风车广场。乔斯琳选了一处游人稀疏的边角。'],
    ['jocelyn',privateMeeting?'我们说好了，只有我们两个人看。坐这边吧。':'这里不太挤。路过的人可以远远看看，但别招呼大家围过来，好吗？'],
    ['daughter','我记得。小风车现在怎样了？'],
    ...(first?.nodeId==='event_a1'&&first.damaged ? [['jocelyn','早先被你拆松的地方已经固定了，只是那次没有先问我，让我到现在还有一点不安。今天要动哪里，先告诉我。'],['daughter','嗯，上次我不该乱拆。这回我都听你的。']] as Line[] : []),
    ['jocelyn','可以调得慢一点，应该会更稳。也可以留着现在偶尔停一下的样子，以后再慢慢想。'],
    ['narrator','她把工具放在手边，指尖轻轻扶住底座。'],
    ['jocelyn','不用每一次都转满一圈……只是我们说好的事情，我希望还算数。'],
  ]
}
export function eventOptions(run:EventProgress,id:EventNodeId):EventOption[]{
  if(id==='event_b1'||id==='event_b2'||id==='event_b3')return exchangeOptions(run,id)
  const exitOutcome:EventOutcome=id==='event_a1'?{nodeId:id,mode:'exit',participation:null,damaged:false,boundaryResponse:'礼貌退出，没有碰动小风车'}:id==='event_a2'?{nodeId:id,mode:'exit',location:null,sharing:null,consent:false,boundaryResponse:'polite_exit'}:{nodeId:id,mode:'exit',toy:'unadjusted',keptPromise:null,consequence:'respectful_exit'}
  const exit:EventOption={id:'exit',label:'礼貌退出这次合作',relationshipDeltas:{jocelyn:0},outcome:exitOutcome,summary:'女儿礼貌退出小风车合作，向乔斯琳说明不再安排后续试转。',lines:[
    ['daughter','我想了想，小风车的事之后我就不一起弄啦。先跟你说一声，免得你一直等我。'],
    ['jocelyn','嗯……知道了。我会自己慢慢弄。平时还是可以说话的。'],
    ['narrator','乔斯琳点了点头，把小风车收回工具袋。这次合作便停在这里，你们道别后各自离开。'],
  ]}
  if(id==='event_a1')return [
    {id:'a1_observe',label:'按她的说明一起观察',relationshipDeltas:{jocelyn:5},outcome:{nodeId:id,mode:'continue',participation:'observe',damaged:false,boundaryResponse:'先询问并按说明扶稳底座'},summary:'女儿按乔斯琳的说明扶稳底座、一起观察；两人发现小轴摩擦，小风车暂未修好。',lines:[
      ['daughter','我扶这里可以吗？你转的时候，我看它在哪里停。'],['jocelyn','可以，别压到这根轴……对，就是这样。'],['narrator','你按她指的位置稳住底座，等叶轮慢慢转来。卡顿总在同一小段出现，你把位置指出来，由乔斯琳检查结构。'],['jocelyn','是小轴这里在蹭。不是靠多加一点魔力就能解决的，我还要慢慢调。'],['daughter','那至少找到卡住的地方啦！'],['narrator','她轻轻点头，把零件收好。小风车虽未修好，两人约好下回接着看。'],
    ]},
    {id:'a1_listen',label:'坐下来陪她讲解',relationshipDeltas:{jocelyn:5},outcome:{nodeId:id,mode:'continue',participation:'listen',damaged:false,boundaryResponse:'只陪伴倾听，没有擅动工具'},summary:'女儿坐在一旁倾听；乔斯琳自行检查出小轴摩擦，小风车暂未修好，两人约好下回再看。',lines:[
      ['daughter','我还不太懂这些，你能讲给我听吗？我就坐这儿看着，不乱动。'],['jocelyn','这块负责把魔力慢慢送过去，然后是这里……我是不是讲得太细了？'],['daughter','没有。我想知道它为什么总在同一个地方停。'],['narrator','她一边解释一边轻转小轴，终于听见细微的摩擦声。你顺着她的手势听完，在一旁静静陪着她。'],['jocelyn','原来是这里。我下次再试着调调……到时候也可以讲给你听。'],['narrator','小风车仍停在半圈，但她已经找准了卡顿的位置，神情也松快了些。'],
    ]},
    {id:'a1_dismantle',label:'未经同意强行拆动',relationshipDeltas:{jocelyn:-5},outcome:{nodeId:id,mode:'continue',participation:'dismantle',damaged:true,boundaryResponse:'无视先别拆的请求，造成局部松脱和不安'},summary:'女儿擅自拆动，违背乔斯琳先别拆的请求，造成局部松脱损伤和不安；乔斯琳辨明原有小轴摩擦，修复尚未完成。',lines:[
      ['daughter','拆开看不就知道了吗？我来试一下。'],['jocelyn','等一下，我还没有说可以——'],['narrator','你先伸手拧动了连接处，一小片固定件松脱下来。乔斯琳立刻把底座接回去，工具袋也往自己身边收了收。'],['jocelyn','我说过先不要拆。原来只是轴在蹭，现在这里也松了。'],['daughter','我以为这样会快一点。'],['jocelyn','可是这是我的东西。下次要先问我。'],['narrator','她迅速把零件收进袋里，小风车添了一处松脱，空气一下子安静下来。'],
    ]},exit,
  ]
  if(id==='event_a2')return [
    {id:'a2_private',label:'约在学院，只给两人看',relationshipDeltas:{jocelyn:5},outcome:{nodeId:id,mode:'continue',location:'academy',sharing:'private',consent:true,boundaryResponse:'agreed'},summary:'双方同意下次留在学院安静角落，只给两人看，不邀请围观。小风车能够转动但仍偶有停顿。',lines:[
      ['daughter','那就在学院这个角落，只有我们两个人，不叫别人来看。'],['jocelyn','嗯，这样我比较安心。要改主意的话，先和我商量。'],['daughter','说好了。下次还是这里。'],['narrator','她又试着拨转了一次叶轮，转动中仍偶有停顿。你们说定了下回只留在学院角落试看，不叫旁人过来。'],
    ]},
    {id:'a2_square',label:'征得同意，在广场安静试转',relationshipDeltas:{jocelyn:5},outcome:{nodeId:id,mode:'continue',location:'windmill_square',sharing:'quiet_public',consent:true,boundaryResponse:'agreed'},summary:'双方同意下次在河畔风车广场不拥挤的位置试转，路人可远看，但不招呼围观；小风车仍偶有停顿。',lines:[
      ['daughter','要不咱们去风车广场找个安静点的角落？要是你不想去，留在这儿也行。'],['jocelyn','如果不招呼人围过来……可以试试。路过的人远远看一下没关系，我不想被围住。'],['daughter','那咱们挑个偏一点的角落，不喊大家过来。'],['jocelyn','嗯，我同意。下次带它过去。'],['narrator','两人说定了下回在河畔风车广场的安静角落试转，叶轮虽还偶有停顿，气氛却很轻松。'],
    ]},
    {id:'a2_breach',label:'坚持公开围观，结束合作',relationshipDeltas:{jocelyn:-5},outcome:{nodeId:id,mode:'exit',location:null,sharing:null,consent:false,boundaryResponse:'breached'},summary:'女儿坚持招呼围观，乔斯琳摇摇头把风车收了回去，合作就此作罢。',lines:[
      ['daughter','让大家来看才有意思吧。我还是想把人都叫过来。'],['jocelyn','我刚才说了，我不想这样。'],['daughter','可我觉得不该只给两个人看。'],['jocelyn','那这次就不一起做了。小风车我自己带回去。'],['narrator','她把小风车和工具一一收进袋里，站起身来。两人的话僵在这里，这次合作也就此作罢。'],
    ]},exit,
  ]
  const privateMeeting=eventLocation(run,id)==='academy'
  return [
    {id:'a3_stable',label:'兑现约定，调成缓慢稳定',relationshipDeltas:{jocelyn:10},outcome:{nodeId:id,mode:'complete',toy:'stable',keptPromise:true,consequence:'trust'},summary:'女儿兑现既定地点与分享约定，按乔斯琳说明配合，把小风车调成缓慢稳定的版本；玩具仍归乔斯琳，合作阶段结束。',lines:[
      ['daughter','嗯，就按说好的办。能这样慢悠悠稳稳地转，也挺好玩的！'],['jocelyn','那帮我扶一下。我试着把这里调松一点，不用加很强的魔力。'],['narrator','你找准她指的位置扶稳底座。乔斯琳调整小器具的结构，试了几次后，叶轮终于以更慢的速度稳定转动。'],['daughter','这回转得不快，却没有卡住。'],['jocelyn','嗯。你记得我们说的话……我很高兴。'],['narrator',privateMeeting?'你们在安静的角落收起工具，乔斯琳将小风车妥帖收好带走，这段合作告一段落。':'风吹过河畔的边角，你们一同收起工具，乔斯琳将调好的小风车收进袋中带走。'],
    ]},
    {id:'a3_intermittent',label:'兑现约定，保留偶尔停顿',relationshipDeltas:{jocelyn:10},outcome:{nodeId:id,mode:'complete',toy:'intermittent',keptPromise:true,consequence:'trust'},summary:'女儿兑现地点与分享约定，和乔斯琳决定保留小风车偶尔停顿的样子，留作以后仍可一起研究的小玩意；玩具归乔斯琳，阶段结束。',lines:[
      ['daughter','我觉得可以先留着。它停一下，我们就等一下，不一定每次都要转满。'],['jocelyn','你不会觉得白忙了一场吗？'],['daughter','不会呀，咱们本来就是一起研究嘛，不用非得修得多厉害。'],['narrator','她又轻轻拨动叶轮，叶轮转了几圈后停下，又缓缓继续。两人顺着微风看着它转动，气氛安静而自在。'],['jocelyn','那先这样。以后想到别的办法，还能慢慢试。'],['narrator','乔斯琳把小风车收入自己的工具袋，留待日后慢慢研究。'],
    ]},
    {id:'a3_break_promise',label:'违背分享约定，招呼围观',relationshipDeltas:{jocelyn:-5},outcome:{nodeId:id,mode:'complete',toy:'unadjusted',keptPromise:false,consequence:'hurt'},summary:'女儿违背已确认的分享约定，擅自招呼围观；乔斯琳收起小风车，未完成本次调整，关系受挫，阶段结束。',lines:[
      ['daughter','我想让大家都看看——你们过来呀！'],['jocelyn',privateMeeting?'不是说了只有我们两个人吗？':'我们说好不招呼人围过来的。你明明答应了。'],['narrator','附近的目光转过来，乔斯琳把手罩在底座上，随后将小风车收回袋里。'],['daughter','我只是觉得这么好玩，想叫大家也看看嘛。'],['jocelyn','可这不是我们说好的。今天先到这里吧。'],['narrator','周围好奇的目光令她局促起来。她收起未调整完的小风车，失望地独自离开了。'],
    ]},exit,
  ]
}
export function eventSummary(run:EventProgress,option:EventOption){
  const earlier=run.chains.windmill.submitted[0]?.outcome
  return `${option.summary}${eventActivities[option.outcome.nodeId].chainId==='windmill'&&earlier?.nodeId==='event_a1'&&earlier.damaged?'此前擅自拆动留下的损伤与芥蒂仍在。':''}`
}
export function windmillReview(run:EventProgress){
  const chain=run.chains.windmill,last=chain.submitted.at(-1)
  if(!last)return '《停在半圈的小风车》：未开始。'
  const state=chain.status==='completed'?'阶段结束':chain.status==='exited'?'已退出':'尚未完成'
  const details=chain.submitted.map(({outcome:o})=>{
    if(o.nodeId==='event_a1')return o.mode==='exit'?'第一节点礼貌退出。':o.damaged?'曾擅自拆动，造成局部损伤与不安。':o.participation==='listen'?'以倾听继续，当时的小轴摩擦尚待处理。':'按说明一起观察，当时的小轴摩擦尚待处理。'
    if(o.nodeId==='event_a2')return o.mode==='exit'?(o.boundaryResponse==='breached'?'坚持越过分享边界，乔斯琳未同意，合作在分歧中退出。':'礼貌退出，没有达成下一次试转约定。'):`已约在${o.location==='academy'?'学院，只给两人看':'河畔风车广场安静位置，不招呼围观'}；双方同意，玩具仍偶有停顿。`
    if(o.nodeId==='event_a3')return o.mode==='exit'?'第三节点礼貌退出，未完成调整。':`${o.keptPromise?'已守约':'违背分享约定，关系受挫'}；玩具${{stable:'缓慢稳定',intermittent:'保留偶尔停顿',unadjusted:'本次未完成调整'}[o.toy]}，归乔斯琳。`
    return ''
  }).join(' ')
  return `《停在半圈的小风车》：${state}（已提交 ${chain.submitted.length}/3 节点）。${details}`
}
