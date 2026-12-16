# AGENTS.md - SistemaPOS-Heladeria

Reglas para agentes de IA (Claude Code, Codex, Antigravity). Las reglas generales estan en ~/.codex/AGENTS.md.

## Que es
Ventas, comandas, caja, inventario y reportes. Todo local, sin internet y en pesos colombianos. - **100 % offline**: IndexedDB con Dexie; fuentes, Chart.js y Dexie viajan dentro de la app.

## Stack
- Node (npm), Electron

## Comandos
- `npm run start`  (electron .)
- `npm run build`  (electron-builder --win portable)

## Reglas del proyecto
- Verifica (build, pruebas o ejecutar la app) antes de dar un cambio por terminado.
- Un solo servidor de desarrollo a la vez; detenlo al terminar.
