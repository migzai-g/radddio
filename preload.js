const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("api", {
  load: () => ipcRenderer.invoke("lib:load"),
  save: (items) => ipcRenderer.invoke("lib:save", items),
  addFiles: (paths) => ipcRenderer.invoke("lib:addFiles", paths),
  addTracks: (paths) => ipcRenderer.invoke("lib:addTracks", paths),
  pickFiles: () => ipcRenderer.invoke("lib:pickFiles"),
  pickFolder: () => ipcRenderer.invoke("lib:pickFolder"),
  pickTracks: () => ipcRenderer.invoke("lib:pickTracks"),
  pickCover: () => ipcRenderer.invoke("lib:pickCover"),
  coverFromPath: (p) => ipcRenderer.invoke("lib:coverFromPath", p),
  deleteAsset: (p) => ipcRenderer.invoke("lib:deleteAsset", p),
  watchScan: () => ipcRenderer.invoke("watch:scan"),
  pathFor: (file) => webUtils.getPathForFile(file),
  onProgress: (cb) => ipcRenderer.on("lib:progress", (_e, p) => cb(p)),
});
