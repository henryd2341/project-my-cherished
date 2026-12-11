import type { ActivityId, CompleteMessage, WorkId } from '../domain/interaction'
import type { RunState } from '../domain/state'

export const workActivities = {
  work_market: { title: '摊位帮工', locationId: 'market', playerRole: 'daughter', basePay: 200, aiPay: [150, 250], description: '在集市协助整理货物、核对包裹。' },
  work_library: { title: '书架整理', locationId: 'academy', playerRole: 'daughter', basePay: 200, aiPay: [150, 250], description: '按架号整理学院书架，把放错位置的书送回原处。' },
  work_sketch: { title: '速写摊', locationId: 'windmill_square', playerRole: 'daughter', basePay: 300, aiPay: [225, 375], description: '用已经练习过的绘画技巧完成一份速写；绘画熟练度至少 30。' },
} as const
export const isWorkActivity = (id: ActivityId): id is WorkId => id in workActivities
export function fixedWork(id: WorkId, run: RunState): CompleteMessage[] {
  const lines: Record<WorkId, [CompleteMessage['speakerId'], string][]> = {
    work_market: [
      ['narrator', `集市顶棚下堆着刚到的货。${run.profile.daughterName}接下了这一段帮工。`],
      ['daughter', '容易压坏的东西放上面，对吧？'],
      ['narrator', `得到确认后，${run.profile.daughterName}把同类包裹归在一处，沿着柜台留出能走人的空隙。`],
      ['daughter', '咦，这两包长得一样，牌子却不一样，可不能混一块儿。'],
      ['narrator', `人多起来时，${run.profile.daughterName}把已核对的货递到前面，再回头逐项勾掉清单。做得慢一些，总比弄错后重新找一遍好。`],
      ['daughter', '这一边已经齐了哦。'],
      ['narrator', `清单逐项对完，散落的纸绳也收进桶里。${run.profile.daughterName}把空出的通道检查一遍，这段帮工到此结束。`],
      ['daughter', '忙完啦，手都酸了，不过看着货架整整齐齐的真开心！'],
    ],
    work_library: [
      ['narrator', `学院书架旁放着一车待归位的书。${run.profile.daughterName}接过架号清单，先找到各排书架的标牌。`],
      ['daughter', '嗯……先按架号分好，再一排一排送回去。'],
      ['narrator', `${run.profile.daughterName}把书脊上的编号朝外摆齐。一本封面相近的书混在另一类里，${run.profile.daughterName}重新对过编号，把它单独移开。`],
      ['daughter', '不是看封面颜色呀，差一点放错。这里应该按这个号码排。'],
      ['narrator', `较低的书格由${run.profile.daughterName}逐排归位，高处的书则留给值勤人员处理。`],
      ['daughter', '这几本我够不着，先放在这里。剩下就交给我吧。'],
      ['narrator', `小车终于空下来。${run.profile.daughterName}沿着刚整理的书格再核对一遍，把最后一册歪斜的书扶正，完成了这次工作。`],
      ['daughter', '呼——这下全都回原位了。'],
    ],
    work_sketch: [
      ['narrator', `广场风车旁，${run.profile.daughterName}铺好画纸，接下一份简单的人物速写。先商量好大致姿势，再让对方坐稳。`],
      ['daughter', '不用一直绷着。我先画大形，细的地方稍后再看。'],
      ['narrator', `${run.profile.daughterName}用浅线定下头肩的位置，几次抬眼确认比例。风掀起纸角，${run.profile.daughterName}用夹子稳住纸边，放轻手腕描着线条。`],
      ['daughter', '这里画宽了，我改一下。你可以稍微歇一会儿，不必一动不动。'],
      ['narrator', `轮廓稳下来后，${run.profile.daughterName}补上头发与衣领，略去不必要的细节。画面并不华丽，却把安静坐着的样子留在了纸上。`],
      ['daughter', '好了，你看看。这个角度的样子，我觉得抓住了。'],
      ['narrator', '对方看过画面后满意地道谢，把速写小心卷好收进随身包里。'],
      ['narrator', `${run.profile.daughterName}收好碳笔和余下的画纸，拍拍袖口上的炭灰，结束了这段摆摊工作。`],
    ],
  }
  return lines[id].map(([speakerId, text]) => ({ id: crypto.randomUUID(), role: speakerId === 'daughter' ? 'user' : 'assistant', speakerId, speakerName: speakerId === 'daughter' ? run.profile.daughterName : '旁白', text, createdAt: Date.now() }))
}
