# Ingeniería bajo restricciones reales — TecniRuta Local-First

Proyecto de la actividad grupal sobre **Temática 02: Aplicaciones Local-First y Offline-First**, implementado sin dependencias externas (Node.js v24 puro + PWA con IndexedDB y Service Worker).

## Estructura del repositorio
- `poc/`: Prueba de concepto funcional (`server.js` + interfaz PWA en `public/`).
- `experiments/`: Script automatizado `run_experiments.js` y resultados en `results/evidencias.md`.
- `docs/`:
  - [01-publicacion-foro.md](docs/01-publicacion-foro.md): Texto listo para publicar en el foro.
  - [02-informe-tecnico.md](docs/02-informe-tecnico.md): Desarrollo completo de las 4 Fases.
  - [03-diagramas.md](docs/03-diagramas.md): Diagramas Mermaid de arquitectura, flujo y conflictos.
  - [04-guion-video.md](docs/04-guion-video.md): Guion cronometrado de 6 minutos para el video.

## Cómo ejecutar la Prueba de Concepto (PoC)
```bash
node poc/server.js
```
Luego abre `http://127.0.0.1:3000` en tu navegador (puedes abrir una segunda pestaña con `http://127.0.0.1:3000/?device=tablet-02` para simular dos técnicos).

## Cómo ejecutar los experimentos automatizados
```bash
node experiments/run_experiments.js
```
Esto levanta un servidor temporal, ejecuta los 3 experimentos (operación offline, conflicto LWW vs Optimistic 409, y red intermitente con 40% de fallos 503) y actualiza `experiments/results/evidencias.md`.
