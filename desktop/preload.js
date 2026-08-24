// Preload mínimo: el puente del selector de pantalla (Windows/Linux) y el
// escaneo mDNS de backends en la red local (login → "Buscar en mi red").
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("nexaPicker", {
  list: () => ipcRenderer.invoke("picker:sources"),
  choose: (id) => ipcRenderer.send("picker:choose", id),
});

contextBridge.exposeInMainWorld("nexaDiscovery", {
  scan: () => ipcRenderer.invoke("discovery:scan"),
});
