# Evidencias Experimentales — TecniRuta Local-First

Fecha de ejecución: 2026-12-18T06:36:04.111Z

## Experimento 1: Operación Offline y Sincronización en Lote
- Operaciones encoladas offline: **12** (10 creaciones, 2 actualizaciones)
- Tiempo de encolado local: **1.08 ms**
- Estado HTTP de sincronización: **200**
- Tiempo total de sincronización: **20.41 ms**
- Operaciones aplicadas en servidor: **12/12**
- Órdenes totales en servidor: **13**
- Pérdida de datos: **0%**

## Experimento 2 (Situación Adversa): Conflicto Concurrente entre 2 Dispositivos Offline
### 2A. Estrategia Inicial: Last-Write-Wins (LWW)
- Respuesta Dispositivo A: **HTTP 200**
- Respuesta Dispositivo B: **HTTP 200**
- Sobrescrituras silenciosas detectadas: **1**
- Diagnóstico final guardado: `Diagnóstico Técnico B: Solo falta combustible`
- ¿Se perdió el diagnóstico del Técnico A sin aviso?: **SÍ (Pérdida silenciosa)**

### 2B. Estrategia Reconsiderada: Optimistic Locking (HTTP 409)
- Respuesta Dispositivo A: **HTTP 200**
- Respuesta Dispositivo B: **HTTP 409**
- Conflictos detectados y retenidos para resolución: **1**
- Diagnóstico preservado en servidor (Técnico A): `Diagnóstico Técnico A: Bomba dañada`
- Diagnóstico preservado en cliente (Técnico B): `Diagnóstico Técnico B: Solo falta combustible`

## Experimento 3 (Situación Adversa): Red Intermitente (40% fallos 503) y Cola de 200 Operaciones
- Operaciones totales encoladas: **200** (lotes de 20)
- Fallos HTTP 503 simulados: **9**
- Reintentos ejecutados: **9**
- Duplicados ignorados por idempotencia (`opId`): **20**
- Órdenes finales en servidor: **203** (3 semilla + 200 nuevas = 0 duplicados)
- Tiempo total de sincronización con fallos: **506.81 ms**
- Tamaño final de la base de datos JSON: **92.01 KB**
