# 游戏音频素材

文件按游戏用途命名，保留曲名和原始音效名供查找与署名。素材放在 `src/assets/audio/` 而非 `public/`：随游戏构建打包，仅在播放时读取。

进入游戏即尝试播放背景音乐，首曲从实际起播时开始淡入 1.2 秒。若浏览器要求用户交互，首次点击页面或按键后开始，无需先触发音效。

标题和郊外米莉斯河岸各用专曲。家庭登记沿用家的主题；序章结束后恢复地点音乐。小风车剧情使用安静独思，旧书摊剧情使用欢快喧闹。

标题页和游戏内都可在「设置 → 系统设置 → 音量设置」调节：实际音量为主音量 × 类别音量 × 文件音量。试听音乐会暂停现场音乐，退出试听后接着播放；设置只存本机，不写入家庭存档。

## 背景音乐（`bgm/`）

| 文件 | 用途 | 作者 · 曲名 |
| --- | --- | --- |
| `theme-title.ogg` | 标题画面 | 黒魔（Chroma） · 神様の花畑-自宅 |
| `theme-opening-memory.ogg` | 开场／回忆／抒情主题 | 黒魔（Chroma） · Hearts in Sync |
| `location-home.ogg` | 家 | xyce · jet stream |
| `location-academy.ogg` | 校园 | FearofDark · Surfing on a Sine Wave |
| `location-market.ogg` | 集市 | xyce · arbre de vie |
| `location-windmill-square.ogg` | 风车广场 | xyce · arc en ciel |
| `location-riverbank.ogg` | 郊外米莉斯河岸 | FearofDark · These Broken Souls of Mine |
| `mood-quiet-reflection.ogg` | 轻缓／安静／独思 | 黒魔（Chroma） · 想いでの金平糖 |
| `mood-lively-bustle.ogg` | 欢快／激动／喧闹 | 黒魔（Chroma） · 幻妖列車の旅 |

## 音效（`sfx/`）

| 文件 | 用途 | 原始素材 |
| --- | --- | --- |
| `ui-hover.ogg` | 按钮悬停 | `click_003.ogg` |
| `ui-confirm.ogg` | 确认 | `select_002.ogg` |
| `ui-cancel.ogg` | 返回／取消 | `bong_001.ogg` |
| `travel-footsteps.ogg` | 地点切换的脚步声 | [kretopi · steps.ogg](https://freesound.org/people/kretopi/sounds/406750/) |
| `ui-page-turn.wav` | 翻页 | [SpaceJoe · pageturn.wav](https://freesound.org/people/SpaceJoe/sounds/484967/) |
| `action-complete.ogg` | 行动结算完成 | `confirmation_001.ogg` |

随游戏对外分发前，需逐项确认使用许可和署名要求；选材 README 未附授权记录。
