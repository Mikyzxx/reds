// Preload mínimo: solo el puente del selector de pantalla (Windows/Linux). La
// app web no necesita nada del proceso principal.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("nexaPicker", {
  list: () => ipcRenderer.invoke("picker:sources"),
  choose: (id) => ipcRenderer.send("picker:choose", id),
});
