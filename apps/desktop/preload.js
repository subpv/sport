const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  setServer: (url) => ipcRenderer.invoke('set-server', url),
  getServer: () => ipcRenderer.invoke('get-server'),
});
