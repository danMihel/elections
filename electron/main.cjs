// Оболочка: создаёт окно Windows и загружает в него игру.
const { app, BrowserWindow } = require('electron')
const path = require('node:path')

const isDev = process.argv.includes('--dev')

function createWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 1280,
    minHeight: 720,
    backgroundColor: '#0b1220',
    autoHideMenuBar: true,
    title: 'Выборы-2026',
    webPreferences: { contextIsolation: true },
  })

  if (isDev) {
    // разработка: берём игру с dev-сервера Vite (с горячей перезагрузкой)
    win.loadURL('http://localhost:5173')
  } else {
    // релиз: берём собранные файлы из папки dist
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }
}

app.whenReady().then(createWindow)
app.on('window-all-closed', () => app.quit())
