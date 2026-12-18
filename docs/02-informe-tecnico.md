# Informe Técnico — Ingeniería bajo restricciones reales
**Temática:** 02 | Aplicaciones Local-First y Offline-First  
**Escenario:** TecniRuta Servicios S.A.S.

---

## FASE 1 — Comprender el problema

### Escenario empresarial
**TecniRuta Servicios S.A.S.** es una pequeña empresa de mantenimiento técnico (motobombas, plantas eléctricas y cuartos fríos) que atiende fincas, cooperativas y pequeños comercios en zonas rurales. Sus técnicos utilizan tabletas Android de gama media/baja para consultar órdenes de servicio, registrar diagnósticos, anotar repuestos y cerrar visitas.

### Necesidades del cliente
1. Consultar y editar órdenes de servicio en campo **sin depender de internet**.
2. Registrar nuevas órdenes de emergencia directamente en la finca.
3. Sincronizar automáticamente los cambios cuando el técnico recupera señal o regresa a la oficina.
4. Evitar pérdida de información cuando la red es intermitente o dos técnicos editan la misma orden.

### Restricciones
- **Económicas:** Presupuesto muy limitado; no es viable pagar licencias SaaS por usuario ni contratar planes de datos ilimitados.
- **Tecnológicas:** Tabletas con poca memoria RAM y almacenamiento modesto; conectividad 3G intermitente o nula en el 70% de la ruta.
- **Operativas:** Los técnicos no pueden esperar pantallas de carga ni perder datos si la aplicación se cierra o falla la red a mitad de una sincronización.

### Preguntas previas y supuestos
- **Preguntas clave:** ¿Con qué frecuencia dos técnicos editan la misma orden? ¿Cuánto tiempo máximo pasa un dispositivo sin sincronizar? ¿Qué tamaño promedio tiene una orden? ¿Qué ocurre si se borra la caché del navegador?
- **Supuestos:** Cada técnico trabaja principalmente sobre sus órdenes asignadas, pero ocasionalmente ocurre reasignación o edición concurrente; el volumen diario es bajo (~10–30 órdenes por técnico); el servidor central puede correr en un equipo modesto de oficina o VPS económico.

---

## FASE 2 — Evaluar alternativas

| Criterio | Alternativa 1: Web Cloud-First (SPA + API REST) | Alternativa 2: App Nativa + Firebase/BaaS | Alternativa 3: PWA Local-First (IndexedDB + Service Worker) |
| :--- | :--- | :--- | :--- |
| **Operación Offline** | Nula (falla sin red) | Buena (SDK offline integrado) | Excelente (100% funcional offline) |
| **Costo** | Bajo | Medio/Alto (cuotas por lecturas/escrituras al escalar) | Muy bajo (sin licencias ni BaaS) |
| **Mantenimiento** | Simple | Alto (Android/iOS + SDK propietario) | Medio (un solo código web estándar) |
| **Dependencia de terceros** | Baja | Alta (vendor lock-in con Firebase) | Nula (estándares web + Node.js) |
| **Rendimiento en gama baja** | Depende de la red | Bueno, pero app pesada | Muy rápido (lectura/escritura local) |

### Decisión inicial
Se seleccionó la **Alternativa 3 (PWA Local-First con IndexedDB + Service Worker)** por su costo cero en licencias, independencia de proveedores y capacidad de operar offline. Como estrategia inicial de resolución de conflictos se eligió **Last-Write-Wins (LWW)** por su simplicidad de implementación.

---

## FASE 3 — Experimentar y comprobar

Se construyó una Prueba de Concepto funcional en `poc/` (servidor Node.js sin dependencias externas + PWA con IndexedDB y Service Worker) y se ejecutó la batería automatizada `experiments/run_experiments.js`.

### Experimento 1: Operación Offline y Sincronización en Lote
- **Procedimiento:** Se simularon 12 operaciones offline (10 creaciones y 2 actualizaciones) encoladas localmente con `opId` único y luego sincronizadas al reconectar.
- **Resultados:** Encolado local en **1.08 ms**; sincronización completa en **20.41 ms** (`HTTP 200`); **13** órdenes persistidas en servidor; **0% pérdida de datos**.

### Experimento 2 (Situación Adversa): Conflicto Concurrente entre 2 Dispositivos Offline
- **Procedimiento:** `tablet-01` (Técnico A) y `tablet-02` (Técnico B) editaron la misma orden `ORD-001` (`version: 1`) estando offline.
- **Resultados con LWW (Decisión inicial):** Ambos recibieron `HTTP 200`, pero se registró **1 sobrescritura silenciosa**. El diagnóstico del Técnico A (`Diagnóstico Técnico A: Bomba dañada`) fue reemplazado sin aviso por el del Técnico B.
- **Resultados con Optimistic Locking (Alternativa):** `tablet-01` aplicó su cambio (`HTTP 200`, `version: 2`), mientras `tablet-02` recibió **`HTTP 409 Conflict`**. El servidor preservó ambas versiones para resolución manual (**0% pérdida silenciosa**).

### Experimento 3 (Situación Adversa): Red Intermitente (40% fallos 503) y Cola de 200 Operaciones
- **Procedimiento:** Se encolaron 200 operaciones en lotes de 20 con una tasa de fallo simulada del 40% (`HTTP 503`) y se reenvió deliberadamente un lote ya procesado para validar idempotencia.
- **Resultados:** Se produjeron **9 fallos 503** y **9 reintentos**; **20 duplicados fueron ignorados** gracias al `opId`; el servidor terminó con **203 órdenes exactas** (3 semilla + 200 nuevas = **0 duplicados**). Tiempo total: **506.81 ms**. Tamaño final de BD: **92.01 KB**.

---

## FASE 4 — Reconsiderar las decisiones

### ¿Qué decisiones se mantienen?
- **Arquitectura PWA Local-First (IndexedDB + Service Worker):** Se mantiene. Los experimentos confirmaron latencia local de ~1 ms y operación continua sin red.
- **Cola Outbox con `opId` idempotente y lotes pequeños:** Se mantiene. Demostró tolerancia a fallos intermitentes (`503`) con cero duplicados.

### ¿Qué decisiones se modifican?
- **Resolución de conflictos:** Se **descarta LWW** como estrategia por defecto y se adopta **Optimistic Locking (`version` + `HTTP 409`)** con bandeja visual de resolución, porque LWW provocó pérdida silenciosa de datos críticos en el Experimento 2.
- **Respaldo local:** Se añade exportación manual a JSON desde IndexedDB para mitigar el riesgo de limpieza de caché del navegador.

### Aspectos que requieren investigación futura
- Compactación periódica de `processedOps` para evitar crecimiento indefinido de metadatos de idempotencia.
- Cifrado local de datos sensibles en IndexedDB si las tabletas se extravían.
