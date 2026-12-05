import { contextBridge, ipcRenderer } from 'electron';
import type { Progress, VaultAPI } from '../shared/types';

const api: VaultAPI = {
  platform: process.platform,
  state: () => ipcRenderer.invoke('vault:state'),
  pickDirectories: (multiple) => ipcRenderer.invoke('vault:pick', multiple),
  scan: (options) => ipcRenderer.invoke('vault:scan', options),
  cancel: () => ipcRenderer.invoke('vault:cancel'),
  setDate: (libraryId, fileIds, date) => ipcRenderer.invoke('vault:date', libraryId, fileIds, date),
  setKeeper: (libraryId, groupId, keeperId) =>
    ipcRenderer.invoke('vault:keeper', libraryId, groupId, keeperId),
  plan: (libraryId, options) => ipcRenderer.invoke('vault:plan', libraryId, options),
  execute: (planId) => ipcRenderer.invoke('vault:execute', planId),
  reveal: (fileId) => ipcRenderer.invoke('vault:reveal', fileId),
  openFolder: (folder) => ipcRenderer.invoke('vault:open-folder', folder),
  exportReport: (id) => ipcRenderer.invoke('vault:report', id),
  thumbnail: (id) => `media://thumbnail/${encodeURIComponent(id)}`,
  original: (id) => `media://original/${encodeURIComponent(id)}`,
  onProgress: (callback) => {
    const listener = (_event: unknown, progress: Progress) => callback(progress);
    ipcRenderer.on('vault:progress', listener);
    return () => ipcRenderer.removeListener('vault:progress', listener);
  },
};
contextBridge.exposeInMainWorld('vault', api);
