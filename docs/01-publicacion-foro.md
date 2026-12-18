Asunto: Grupo XX — Aplicaciones Local-First y Offline-First

Integrantes:

- Paulo Rafael Orrala Arriaga
- Carlos Fernando Patiño Garcia
- Angel Alejandro Villón Panimboza

1. Escenario empresarial:
   TecniRuta Servicios S.A.S. es una PyME de mantenimiento técnico en zonas rurales (motobombas, plantas eléctricas y cuartos fríos). Sus técnicos utilizan tabletas de gama media/baja en rutas donde el 70% del tiempo no hay conectividad estable. Necesitan consultar, crear y actualizar órdenes de servicio sin internet, sincronizando al recuperar señal, sin pagar licencias SaaS costosas ni perder información por cortes de red.

2. Alternativas consideradas:
   Se compararon tres opciones:

- Web Cloud-First (SPA + API): descartada porque falla completamente sin conexión.
- App Nativa + Firebase BaaS: buen soporte offline, pero implica costos variables por lectura/escritura y dependencia de proveedor (vendor lock-in).
- PWA Local-First (IndexedDB + Service Worker + servidor Node.js): seleccionada inicialmente por costo cero en licencias, uso de estándares web y respuesta local inmediata. Como estrategia inicial de conflictos se eligió Last-Write-Wins (LWW) por simplicidad.

3. Experimentación:
   Se implementó una Prueba de Concepto funcional (PWA + servidor REST en Node.js) y se ejecutaron tres pruebas controladas:

- Experimento 1 (Operación Offline): 12 operaciones (10 creaciones, 2 ediciones) encoladas en 1.08 ms y sincronizadas en 20.41 ms con 0% de pérdida de datos.
- Experimento 2 (Situación Adversa — Conflicto concurrente): Dos dispositivos editaron offline la orden ORD-001. Con LWW (decisión inicial) hubo 1 sobrescritura silenciosa y se perdió el diagnóstico del Técnico A. Al cambiar a Optimistic Locking (HTTP 409), el servidor detectó el conflicto y preservó ambas versiones sin pérdida silenciosa.
- Experimento 3 (Situación Adversa — Red intermitente): Se sincronizaron 200 operaciones en lotes de 20 con 40% de fallos HTTP 503 simulados y reenvío de un lote repetido. Se registraron 9 fallos y 9 reintentos, 20 duplicados ignorados por idempotencia (opId), 203 órdenes finales (0 duplicados) en 506.81 ms y 92.01 KB en base de datos.

4. Decisión final:
   Se mantiene la arquitectura PWA Local-First con cola outbox e idempotencia por opId, ya que demostró ser rápida y resiliente ante cortes de red. Sin embargo, se modifica la estrategia de conflictos: se reemplaza LWW por Optimistic Locking (HTTP 409) con resolución manual en interfaz, y se incorpora exportación de respaldo local JSON ante el riesgo de limpieza de caché del navegador.

5. Video explicativo y demostrativo:
   [Enlace al video de 5-8 minutos]

6. Recursos y evidencias:
   https://github.com/angelcontres/ingenieria-foro
