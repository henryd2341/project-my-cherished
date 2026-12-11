import { createApp } from 'vue'
import { createPinia } from 'pinia'
import GameEntry from './ui/GameEntry.vue'
import './ui/style.css'
import './ui/welcome.css'
import './ui/archives.css'
import './ui/desk.css'
import './ui/guide.css'

createApp(GameEntry).use(createPinia()).mount('#app')
