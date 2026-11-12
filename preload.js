// preload.js — puente seguro entre la interfaz y el sistema operativo.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  saveFile: (payload) => ipcRenderer.invoke('file:save', payload),
  getInfo: () => ipcRenderer.invoke('app:info')
});
