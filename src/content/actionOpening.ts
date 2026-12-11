import type { ActivityId } from '../domain/interaction'
import type { RunState } from '../domain/state'
import { locations, type LocationId } from './daily'
import { isWorkActivity, workActivities } from './work'

export function actionOpening(id: ActivityId, profile: Pick<RunState['profile'], 'daughterName' | 'parentName' | 'parentRole'>, location: LocationId): string {
  const daughter = profile.daughterName, place = locations[location].name
  if (isWorkActivity(id)) {
    const scene = {
      work_market: `今天的${place}人来人往。顶棚下堆着刚到的货，摊主忙着招呼客人，连包裹上的签条都没来得及看。${daughter}上前问起帮工的事：这批货要按签条核对，再分堆码好。`,
      work_library: `${place}的书架旁停着一辆小推车，车上是今天还回来的书。${daughter}从值勤人员手里接过架号清单，准备把书一本本送回原处。`,
      work_sketch: `${daughter}在${place}支起画板，用夹子压住被河风掀起的纸角。一位想留张速写的客人在摊前坐下，等她起笔。`,
    }[id]
    return `${scene}这份活的报价是 ${workActivities[id].aiPay.join('–')} 币。`
  }
  switch (id) {
    case 'talk_parent': return `${daughter}把椅子挪到${profile.parentRole === 'father' ? '父亲' : '母亲'}${profile.parentName}身旁。两人坐在家里的窗边，正好有空聊聊今天的事。`
    case 'talk_jocelyn': return `${place}的长椅上，乔斯琳把几枚小零件排在摊开的工具袋上。${daughter}在她身边停下，想听听这么薄的垫圈能派什么用场。`
    case 'talk_hudson': return `在${place}的走廊上，哈德森一边卷起袖口，一边跟${daughter}打招呼。他放学后还要回家帮忙，${daughter}想听他说说家里忙起来是什么样子。`
    case 'talk_berenice': return `贝雷妮丝坐在${place}的窗边，手里的书刚翻过一页。${daughter}走到她身旁，只是想坐一会儿，和她说几句闲话。`
    case 'explore_river': return `${daughter}出了城，沿着城郊的米莉斯河岸散步。河水从堤下流过，浅滩旁的草叶被风吹得翻了面。她放慢脚步，想看看这一带有什么新鲜事。`
    case 'event_a1': return `${daughter}经过${place}的一处安静角落时，看见乔斯琳正修一架桌面小风车。叶轮转了半圈就停了。${daughter}站在桌旁，看乔斯琳俯下身去端详那根细轴。`
    case 'event_a2': return `乔斯琳又把小风车带到了${place}。这回叶轮转过了先前卡住的位置，偶尔还是会停一下。${daughter}来和她看看这次调得怎样，也聊聊下次去哪里试转、给谁看。`
    case 'event_a3': return `${daughter}按约来到${place}的安静角落。乔斯琳带来了小风车，把工具摆在手边。两人这次见面，是要再试一回叶轮，商量它还要不要调。`
    case 'event_b1': return `${place}刚放学，哈德森就把一捆扎着麻绳的旧书放到课桌上。他想周末到河畔风车广场摆个换书摊，找来${daughter}和贝雷妮丝，三个人围着这捆书商量起来。`
    case 'event_b2': return `周日下午，${daughter}、哈德森和贝雷妮丝在${place}摆起了约好的旧书摊。一个小男孩抱着缺了封底的薄画册，眼睛却盯着高年级男生手里的精装厚书。两个人都在摊前等着，想听听这两本书怎么换。`
    case 'event_b3': return `周一清晨，${daughter}和哈德森、贝雷妮丝坐在${place}的石阶上吃早点。说起周末摆过的旧书摊，三个人正好有空聊聊各自的感受，还有下回想不想再去。`
  }
}
