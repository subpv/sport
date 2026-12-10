// Desktop shell: a window onto your Sport server. The UI itself is served by the server,
// so desktop users always get the latest version without reinstalling.
const { app, BrowserWindow, Menu, ipcMain, shell, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const cfgFile = () => path.join(app.getPath('userData'), 'config.json');
const readCfg = () => { try { return JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); } catch { return {}; } };
const writeCfg = (c) => fs.writeFileSync(cfgFile(), JSON.stringify(c, null, 2));

let win;

function load() {
  const { serverUrl } = readCfg();
  if (serverUrl) win.loadURL(serverUrl);
  else win.loadFile(path.join(__dirname, 'setup.html'));
}

function createWindow() {
  const cfg = readCfg();
  win = new BrowserWindow({
    width: cfg.width || 1280, height: cfg.height || 860, minWidth: 380, minHeight: 600,
    backgroundColor: '#0d1016', title: 'Sport', icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.on('close', () => { const [width, height] = win.getSize(); writeCfg({ ...readCfg(), width, height }); });
  // links to other sites (e.g. map attribution) open in the normal browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    const server = readCfg().serverUrl;
    if (server && url.startsWith(server + '/api/media/')) return { action: 'allow' };
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('did-fail-load', (e, code, desc, url) => {
    if (!url || url.startsWith('file:')) return;
    dialog.showMessageBox(win, { type: 'warning', message: `Can't reach your server (${desc}).`, detail: url, buttons: ['Retry', 'Change server'] })
      .then(({ response }) => (response === 0 ? load() : win.loadFile(path.join(__dirname, 'setup.html'))));
  });
  load();
}

ipcMain.handle('set-server', (e, url) => { writeCfg({ ...readCfg(), serverUrl: url }); load(); });
ipcMain.handle('get-server', () => readCfg().serverUrl || '');

Menu.setApplicationMenu(Menu.buildFromTemplate([
  { label: 'App', submenu: [
    { label: 'Change server…', click: () => win.loadFile(path.join(__dirname, 'setup.html')) },
    { role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'quit' },
  ] },
  { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'togglefullscreen' }] },
]));

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
