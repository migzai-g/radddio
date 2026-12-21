const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("api", {
  load: () => ipcRenderer.invoke("lib:load"),
  save: (items) => ipcRenderer.invoke("lib:save", items),
  addFiles: (paths) => ipcRenderer.invoke("lib:addFiles", paths),
  pickFiles: () => ipcRenderer.invoke("lib:pickFiles"),
  pickCover: () => ipcRenderer.invoke("lib:pickCover"),
  coverFromPath: (p) => ipcRenderer.invoke("lib:coverFromPath", p),
  deleteAsset: (p) => ipcRenderer.invoke("lib:deleteAsset", p),
  pathFor: (file) => webUtils.getPathForFile(file),
});
