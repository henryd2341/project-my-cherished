import type { EventChoice, EventOutcome, EventProgress } from '../domain/events'
import type { EventOption, Line } from './events'

export const exchangeActivities = {
  event_b1: { title:'风车下的旧书摊', chainId:'exchange', participantIds:['daughter','hudson','berenice'], locationId:'academy', playerRole:'daughter', description:'放学后，哈德森搬来一捆用麻绳扎着的旧书，拉着你和贝雷妮丝盘算周末去风车广场摆摊换书。' },
  event_b2: { title:'一本薄书，一本厚书', chainId:'exchange', participantIds:['daughter','hudson','berenice'], locationId:'windmill_square', playerRole:'daughter', description:'周日下午的风车广场正热闹，摊前来了个抱薄画册的小男孩，眼巴巴望着别人手里厚厚的精装书。' },
  event_b3: { title:'周一清晨的石阶', chainId:'exchange', participantIds:['daughter','hudson','berenice'], locationId:'academy', playerRole:'daughter', description:'周末过去，三人在学院石阶旁吃早点，聊起那趟摆摊的乐子与疙瘩。' },
} as const
export type ExchangeNode = keyof typeof exchangeActivities
export type ExchangeOutcome = Extract<EventOutcome,{nodeId:ExchangeNode}>
export const exchangeRuleNames = {voluntary:'看对眼就能换',explicit_conditions:'查清书况再换'} as const
export const intentionNames = {continue:'下回还一块儿摆摊',reconsider:'想好了再定',stop:'不再一起摆摊'} as const
const timeBoundary='下午三点收摊，哈德森准时回酒馆帮忙'
const responsibilities={daughter:'收书签、记账和卷桌布',hudson:'扛书支摊，三点准时回家',berenice:'翻看书页、盯着别吃亏'}
const noConcerns={hudson:null,berenice:null}
const timeConcern='女儿硬拉着哈德森留下来搬书，害得他赶回酒馆晚了。'
const ruleConcern='女儿没问过贝雷妮丝就自己拍板改了换法，把她晾在一边。'
function agreement(run:EventProgress){const o=run.chains.exchange.submitted[0]?.outcome;if(o?.nodeId!=='event_b1'||!o.jointConsent||!o.rule)throw new Error('缺少三人约定的旧书摊安排');return o}
function trial(run:EventProgress){const o=run.chains.exchange.submitted[1]?.outcome;if(o?.nodeId!=='event_b2'||o.mode!=='continue')throw new Error('缺少旧书摊试摆经过');return o}
export function exchangeOutcomeText(o:ExchangeOutcome):string{
  if(o.nodeId==='event_b1')return o.mode==='exit'?'女儿推说想去别处玩，三人各自抱着书散开了。':`三人约好周末去风车广场摆旧书摊：${o.timeBoundary}；女儿${o.responsibilities!.daughter}，哈德森${o.responsibilities!.hudson}，贝雷妮丝${o.responsibilities!.berenice}，换书照“${exchangeRuleNames[o.rule!]}”来。`
  if(o.nodeId==='event_b2')return o.mode==='exit'?'女儿半途打了退堂鼓，旧书摊没摆成。':`风车广场的旧书摊收尾了，用的是“${exchangeRuleNames[o.actualRule!]}”${o.ruleChange==='unchanged'?'':o.adjustmentConsent?'（大伙商量后改的）':'（女儿临时硬改的）'}。${o.respectedTime?'哈德森踩着点跑回了酒馆。':o.dissatisfaction.hudson}${o.dissatisfaction.berenice??'贝雷妮丝对这回摆摊挺满意。'}`
  const wishes=o.mode==='exit'?'三人没定下回的打算，各自进了教室。':`哈德森：${intentionNames[o.intentions.hudson!]}；贝雷妮丝：${intentionNames[o.intentions.berenice!]}。${Object.values(o.crossedBoundaries).some(Boolean)?'女儿硬逼着同伴答应，几人不欢而散。':'几人把心里话说开，高高兴兴散了。'}`
  return `${wishes}${o.unresolved.hudson?` 哈德森记着：${o.unresolved.hudson}`:''}${o.unresolved.berenice?` 贝雷妮丝记着：${o.unresolved.berenice}`:''}`
}
export function exchangeOpening(run:EventProgress,id:ExchangeNode):Line[]{
  if(id==='event_b1')return [
    ['narrator','放学铃刚响过不久，教室里已经空了一大半。哈德森却吭哧吭哧抱着一摞用麻绳扎着的旧书挪过来，咚一声放在靠窗的空桌上。'],
    ['hudson','《深海异闻录》和《南方铁路旅行记》，我都翻了三遍啦！周末咱们去风车广场铺块布摆个换书摊吧，想看新故事也不用花零花钱买！'],
    ['narrator','贝雷妮丝原本只是顺路回来拿落下的丝绒手套，瞥见那摞书角卷得像波浪一样的旧书，停下脚步用指尖挑起最上面那本的书脊。'],
    ['berenice','就你这几本像刚从水里捞出来的旧书？一个人去广场摆摊，准被街上的半大孩子拿两本缺页破册子换走你的精装本，回头还得笑嘻嘻给人道谢。'],
    ['hudson','哪有那么傻！不过……我一个人搬来搬去确实顾不过来。'],
    ['daughter','我也去我也去！肯定能换到好多稀奇古怪的故事书！你们周末都能待到几点呀？'],
    ['hudson','我三点整必须往回跑！我妈酒馆里那时候正上客，端盘子洗杯子全等着我呢。扛书支摊我全包了，到点可真得走。'],
    ['daughter',`那咱们就${timeBoundary}！我${responsibilities.daughter}，你${responsibilities.hudson}。`],
    ['berenice',`行吧，那我${responsibilities.berenice}。真要一起摆，可别等出了岔子才手忙脚乱。`],
    ['hudson','痛快！那有人拿着书来换，咱们怎么定换还是不换？'],
  ]
  const first=agreement(run)
  if(id==='event_b2')return [
    ['narrator','周日下午的风车广场晒得暖洋洋的，水力大风车的木叶在河风里缓缓转动，不远处的糖炒栗子摊飘来焦甜的香气。三人在石狮旁铺开一块蓝格子布，十几本旧书一字排开，没多久就围过来好几个放假的孩子和街坊。'],
    ['daughter',`咱们说好照“${exchangeRuleNames[first.rule!]}”来！大伙儿随便挑，看好哪本喊一声就行！`],
    ['berenice',`我都记在帕子角下的便签上呢：你${first.responsibilities!.daughter}，哈德森${first.responsibilities!.hudson}，我${first.responsibilities!.berenice}。`],
    ['narrator','刚换出去两本游记，摊前挤进来一个穿补丁背带裤的小男孩。他怀里紧紧抱着一本薄薄的《会飞的锡兵》，两只眼睛直勾勾盯着高年级男生手里刚挑中的精装厚书《骑士与高地》。'],
    ['narrator','高年级男生接过薄画册一翻，发现封底早没了，锡兵脸上还被谁用蜡笔画了撇八字胡，顿时皱起眉要往回递；小男孩的脖子一下子缩了回去。'],
    ['berenice','一本薄得像小册子，一本厚得能当枕头，连封底都扯掉了。怎么处理得按咱们上回说好的来，不然两头都觉得亏。'],
    ['narrator',`便签压在蓝布角上，写着“${first.timeBoundary}”。广场钟楼的指针正悄悄爬向那个钟点。`],
    ['hudson','哎呀，围着的人越来越多……可酒馆晚市快开了，我得留神着别晚了。'],
    ['daughter','要是想改个换法，得问问看书的人和你们俩吧？剩下的书待会儿咱们也各自抱回去！'],
  ]
  const prior=trial(run)
  return [
    ['narrator','周一早自习前，广场上的热闹散了，校园里只有麻雀在梧桐枝上叽叽喳喳。三人并排坐在爬满常春藤的石阶旁吃早点。'],
    ...(prior.dissatisfaction.hudson ? [['narrator',prior.dissatisfaction.hudson]] as Line[] : []),
    ...(prior.dissatisfaction.berenice ? [['narrator',prior.dissatisfaction.berenice]] as Line[] : []),
    ['daughter',`周末照“${exchangeRuleNames[prior.actualRule!]}”摆过一回摊啦，你们觉得怎么样？`],
    ['hudson',prior.dissatisfaction.hudson?'别提了，那天晚回去一刻钟，酒馆里杯子堆成山，客人在前头喊，我妈气得罚我把整个柜台刷了两遍。你道了歉我听着，可下回真不能这么误事。':'嘿嘿，那天我踩着点跑回酒馆，正好赶上晚市第一拨客人！我妈一高兴，今早特意多烤了两个热乎黄油面包让我带给你们！'],
    ['berenice',prior.dissatisfaction.berenice?'我可不像哈德森那么好哄。那天你问都不问我就自己拍板，把我晾在旁边像个傻瓜。光说两句软话可不算数。':'说实话，我本来以为你肯定会把摊子弄得一团糟，没想到全程还挺利落的，跟你搭伙倒比想象中省心。'],
    ['daughter','嘿嘿，那……咱们下个月还去不去风车广场摆一回呀？还是换个玩法？'],
    ['hudson',prior.dissatisfaction.hudson?'再摆的话得把几点收摊定死，今天我可不敢随口答应。':'我倒挺喜欢一块儿摆摊的！就是家里酒馆离不开人，每次都得按点散场。'],
    ['berenice',prior.dissatisfaction.berenice?'我再观望观望吧，懒得再陪人白晒太阳。':'去不去都看你咯，反正我家里书架上也还有几本看腻的。'],
  ]
}
export function exchangeOptions(run:EventProgress,id:ExchangeNode):EventOption[]{
  const prior=id==='event_b3'?trial(run):null
  const exitOutcome:ExchangeOutcome=id==='event_b1'?{nodeId:id,mode:'exit',timeBoundary:null,responsibilities:null,rule:null,jointConsent:false}:id==='event_b2'?{nodeId:id,mode:'exit',actualRule:null,ruleChange:'not_run',adjustmentConsent:null,respectedTime:null,dissatisfaction:{...noConcerns}}:{nodeId:id,mode:'exit',intentions:{hudson:null,berenice:null},unresolved:{...prior!.dissatisfaction},crossedBoundaries:{hudson:false,berenice:false}}
  const make=(choice:EventChoice,label:string,outcome:ExchangeOutcome,relationshipDeltas:EventOption['relationshipDeltas'],lines:Line[]):EventOption=>({id:choice,label,outcome,relationshipDeltas,lines,summary:exchangeOutcomeText(outcome)})
  const exit=make('exit','算了，各自散开',exitOutcome,{hudson:0,berenice:0},[
    ['daughter','我想了想，周末还是想去河边抓小虾，摆摊太坐不住啦！'],['hudson','哈哈，也是！那这捆书我抱回宿舍搁着，回头直接借你翻翻。'],['berenice','早说也好，省得周末白跑一趟。那我上马车了，明天见。'],['narrator','哈德森重新扛起那摞书，贝雷妮丝戴上手套转身走向校门外的马车，三人摆摆手散开了。'],
  ])
  if(id==='event_b1')return [
    make('b1_voluntary','只要两人都喜欢就能换',{nodeId:id,mode:'continue',timeBoundary,responsibilities,rule:'voluntary',jointConsent:true},{hudson:5,berenice:5},[
      ['daughter','挑那么细干嘛呀！只要两边翻过书、各自高高兴兴点头就换呗，缺页提前吱一声就行！'],['berenice','真拿你没办法……行吧，既然两头都亲眼看过了、自己乐意，我也不多管闲事。'],['hudson','痛快！就带这一捆，三点钟楼一响我就跑，剩下的你们俩收拾！'],['daughter','一言为定！周末石狮旁边见！'],['narrator','贝雷妮丝叹了口气，还是从文具盒里摸出银杆铅笔在便签上写下三人的名字。哈德森乐呵呵地把纸条夹进《深海异闻录》的封皮里。'],
    ]),
    make('b1_conditions','查清书况、挑妥了再换',{nodeId:id,mode:'continue',timeBoundary,responsibilities,rule:'explicit_conditions',jointConsent:true},{hudson:5,berenice:5},[
      ['daughter','你说得也对！要是换回去发现少了大结局，那得多扫兴呀。咱们还是每本都翻翻页、说好条件再换！'],['berenice','算你难得聪明一回。到时候我来替大伙儿验书页，换不换让他们自己拿主意。'],['hudson','成，多翻两页又不费劲。别忘了三点得散场，我妈等着呢！'],['daughter','放心，我耳朵尖着呢，一听见钟响就催你跑！'],['narrator','贝雷妮丝拿银杆铅笔把各人干的活列得整整齐齐，哈德森在“三点”底下狠狠画了两道粗杠，三人背起书包嘻嘻哈哈出了校门。'],
    ]),exit,
  ]
  if(id==='event_b2'){
    const first=agreement(run),rule=first.rule!,other=rule==='voluntary'?'explicit_conditions':'voluntary'
    const outcome=(ruleChange:'unchanged'|'agreed'|'unilateral',hold=false):ExchangeOutcome=>({nodeId:id,mode:'continue',actualRule:ruleChange==='unchanged'?rule:other,ruleChange,adjustmentConsent:ruleChange==='unchanged'?null:ruleChange==='agreed',respectedTime:!hold,dissatisfaction:{hudson:hold?timeConcern:null,berenice:ruleChange==='unilateral'?ruleConcern:null}})
    const finish:Line[]=[['narrator','夕阳把风车的影子拉得老长，糖炒栗子摊也收了炉。余下的旧书打包叠好，石狮旁又空了出来。']]
    const respectTime:Line[]=[['daughter',`钟敲啦！哈德森快往酒馆跑，剩下的我来${first.responsibilities!.daughter}！`],['hudson','那我真撤了，明早见！剩下这几本拜托你们俩啦！'],['berenice',`我也照说好的${first.responsibilities!.berenice}。没剩几本，很快就能收利索。`]]
    const holdTime:Line[]=[['daughter','哎呀哈德森，这些硬壳书重死了，你帮我扛到街口嘛，就两步路！'],['hudson','钟楼都响过啦！我妈肯定急坏了，真不能再磨蹭……'],['narrator','你拽着他的袖子不肯松手，哈德森急得直挠头，只好咬牙抱起沉甸甸的书捆一路小跑扛到街口，放下书时满头都是汗。'],['hudson','完了完了，这下准挨骂！下回可别这么硬拽着人！']]
    const breakRule:Line[]=[['daughter',`管它上回怎么定的呢，小弟弟多可怜呀！听我的，直接改按“${exchangeRuleNames[other]}”换！`],['berenice','你连问都没问我一句，就把上回说好的全掀了？早知道何必拉我来这儿晒太阳！'],['narrator','你一拍板替两人换了书。两个男生拿着书各自走了，贝雷妮丝却一言不发地抽回那张便签纸，直接塞进了口袋。'],['berenice','书是换成了，可你办事这么独断，我记下了。']]
    return [
      make('b2_observe','照原定换法处理，按时放哈德森走',outcome('unchanged'),{hudson:5,berenice:5},[
        ['daughter',`还是照“${exchangeRuleNames[rule]}”来！哪能看着人家小就乱变主意呀。`],['berenice',rule==='voluntary'?'嗯，既然这样，让哥哥自己翻完决定换不换吧。':'这本画册封底掉了还有涂鸦，按咱们说好的，厚书换薄书得另补一本小书才公道。'],['narrator',rule==='voluntary'?'高年级男生正想摇头，听说锡兵上的八字胡是小男孩自己画着玩的，忽然噗嗤一声笑出来，说家里小妹正好爱看这个，干脆把精装书换给了他。':'小男孩听说不公道，低头从帆布兜里又摸出一本完好无损的《海岛历险记》添上。高年级男生满意地点点头，两本换一本皆大欢喜。'],...respectTime,...finish,
      ]),
      make('b2_adjust','拉着大伙商量，换个法子成交',outcome('agreed'),{hudson:5,berenice:5},[
        ['daughter',`要不咱们改按“${exchangeRuleNames[other]}”试一回？先问问两位哥哥弟弟，还有贝雷妮丝和哈德森，大家都点头再换！`],['berenice','只要当面跟大家把话挑明了、两头都乐意，我也不会硬拦着。'],['hudson','我也行！换书的法子你们定，别误了我回家干活的钟点就行！'],['narrator','四个脑袋凑在蓝布摊前嘀咕了半天，两头都满意地点了头，小男孩欢天喜地抱着书跑了。'],...respectTime,...finish,
      ]),
      make('b2_break_rule','不理贝雷妮丝，自己拍板换掉',outcome('unilateral'),{hudson:0,berenice:-5},[...breakRule,...respectTime,...finish]),
      make('b2_hold_hudson','书照原法子换，却硬拉住哈德森搬书',outcome('unchanged',true),{hudson:-5,berenice:0},[
        ['daughter',`换书还是照“${exchangeRuleNames[rule]}”来，两头看清楚再换！`],['berenice',`我这边照旧${first.responsibilities!.berenice}。可钟点到了，你快松手放哈德森走呀。`],...holdTime,...finish,
      ]),
      make('b2_both','自己拍板换书，还硬留哈德森搬书',outcome('unilateral',true),{hudson:-5,berenice:-5},[...breakRule,...holdTime,...finish]),exit,
    ]
  }
  const old={...prior!.dissatisfaction}
  const resolve=(choice:EventChoice,label:string,proposal:'continue'|'reconsider'|'stop',crossed:('hudson'|'berenice')[]=[]):EventOption=>{
    const intentions={hudson:proposal,berenice:proposal},unresolved={...old}
    const lines:Line[]=[['daughter',proposal==='stop'?'摆这一回就过足瘾啦！下个周末咱们直接去米莉斯河边抓蝌蚪去！':proposal==='reconsider'?'下回少抱几本书、把谁干什么重头分一分再说，今天先不急着定日子啦。':'下个月要是天气好，咱们还一块儿去风车广场摆摊好不好？']]
    for(const person of ['hudson','berenice'] as const){
      if(crossed.includes(person)){
        intentions[person]='stop';const issue=person==='hudson'?'女儿不顾哈德森家里的急事，硬要他继续扛书。':'女儿不听贝雷妮丝的话，硬逼她下回照旧陪同。'
        unresolved[person]=`${old[person]??''}${issue}`
        lines.push([person,person==='hudson'?'我不干了，酒馆里正缺人，哪能老陪你耗到天黑。':'跟你搭伙太累心了，这摊子我可不陪你摆了。'],['daughter',person==='hudson'?'哎呀哈德森，少了你谁扛书呀，下回你必须还来嘛！':'贝雷妮丝，别这么小气嘛，就按我说的继续不就行了！'],[person,person==='hudson'?'少来这套！以后摆摊别找我，我乐意帮忙也不是给你当长工的。':'那我也退出了。别指望我次次都顺着你的性子！'])
      }else{
        if(proposal==='continue'&&old[person])intentions[person]='reconsider'
        lines.push([person,intentions[person]==='stop'?(person==='hudson'?'好呀！抓蝌蚪比守摊子带劲多了！新换来的书我晚上读完就借你看。':'行，试过一回好玩就够了，本来也没打算当一辈子书贩子。'):intentions[person]==='reconsider'?(person==='hudson'?'先把谁搬书、几点散场讲死我再琢磨，今天先不一口答应。':'先把各自干什么理顺了再说吧，我回去想想。'):(person==='hudson'?'行啊！下回我带三本《海盗船长日记》来，照样三点前跑！':'成，只要还像上回这么利落，下回算我一个。')],['daughter',person==='hudson'?'太棒啦！':'太好啦！'])
      }
    }
    lines.push(['narrator',Object.values(unresolved).some(Boolean)?'贝雷妮丝合上文具盒，哈德森拎起书包率先走进了教学楼。早点是吃完了，石阶上的气氛却凉了半截。':'贝雷妮丝拍拍裙摆站起身，哈德森笑着把最后一口黄油面包塞进嘴里。早钟刚好敲响，三人嘻嘻哈哈地并肩跑进了教室。'])
    const outcome:ExchangeOutcome={nodeId:'event_b3',mode:'complete',intentions,unresolved,crossedBoundaries:{hudson:crossed.includes('hudson'),berenice:crossed.includes('berenice')}}
    return make(choice,label,outcome,{hudson:crossed.length?(crossed.includes('hudson')?-5:0):5,berenice:crossed.length?(crossed.includes('berenice')?-5:0):5},lines)
  }
  return [resolve('b3_continue','问他们下个月还摆不摆','continue'),resolve('b3_adjust','改改分工，过阵子再定','reconsider'),resolve('b3_stop','摆一回就够啦，下回换别的玩','stop'),resolve('b3_push_hudson','硬要哈德森下回还来扛书','continue',['hudson']),resolve('b3_push_berenice','硬逼贝雷妮丝下回照旧陪着','continue',['berenice']),resolve('b3_push_both','两个都不许推辞，下回照旧','continue',['hudson','berenice']),exit]
}
export function exchangeReview(run:EventProgress){
  const chain=run.chains.exchange
  const state=chain.status==='completed'?'已结束':chain.status==='exited'?'已退出':chain.submitted.length?'进行中':'未开始'
  const details=chain.submitted.map(({outcome})=>outcome.nodeId==='event_b1'||outcome.nodeId==='event_b2'||outcome.nodeId==='event_b3'?exchangeOutcomeText(outcome):'').join(' ')
  return `《风车下的旧书摊》：${state}${chain.submitted.length?`（已完成 ${chain.submitted.length}/3 幕）`:''}。${details}`
}
