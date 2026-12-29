import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { CompanionBridge, CompanionState } from '../shared/companion.ts';

const bridge: CompanionBridge = {
  onPreview: listener => void ipcRenderer.on('companion:preview', (_event, tabId, preview) => listener(tabId, preview)),
  onState: listener => void ipcRenderer.on('companion:state', (_event, state: CompanionState) => listener(state)),
  ready: () => ipcRenderer.send('companion:ready'),
  open: sessionId => ipcRenderer.send('companion:open', sessionId),
  dock: mode => ipcRenderer.send('companion:dock', mode),
  sessionSize: size => ipcRenderer.send('companion:sessionSize', size),
  roam: favourite => ipcRenderer.send('companion:roam', favourite),
  draft: async (text, files, sessionId) =>
    ipcRenderer.invoke(
      'companion:draft',
      text,
      files.map(file => webUtils.getPathForFile(file)),
      sessionId,
    ),
  saveTodo: (sessionId, text) => ipcRenderer.invoke('companion:saveTodo', sessionId, text),
  advise: (sessionId, requestId, value) => ipcRenderer.invoke('companion:advise', sessionId, requestId, value),
  sendSuggestions: (sessionId, suggestions) => ipcRenderer.invoke('companion:sendSuggestions', sessionId, suggestions),
  editing: active => ipcRenderer.send('companion:editing', active),
  hide: () => ipcRenderer.send('companion:hide'),
  move: (dx, dy) => ipcRenderer.send('companion:move', dx, dy),
  hover: over => ipcRenderer.send('companion:hover', over),
};

contextBridge.exposeInMainWorld('companion', bridge);
