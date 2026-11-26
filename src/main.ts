import { createApp } from 'vue'
import { createPinia } from 'pinia'
import '@fontsource/roboto-condensed/400.css'
import '@fontsource/roboto-condensed/600.css'
import '@fontsource/roboto-condensed/700.css'
import './style.css'
import App from './App.vue'

createApp(App).use(createPinia()).mount('#app')
