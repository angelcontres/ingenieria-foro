# Guion del Video Obligatorio (6 minutos — 3 Especialistas)

**Duración objetivo:** 6:00 minutos (dentro del rango obligatorio de 5 a 8 minutos).

## Reparto de Roles (Teórico + Práctico)

| Integrante | Rol Especializado | Parte Teórica | Parte Práctica | Tiempo Total |
| :--- | :--- | :--- | :--- | :--- |
| **Paulo** | **Arquitectura y Alternativas** | Problema, restricciones, comparación de alternativas y decisión inicial (`0:00 - 1:15`) | Demo Offline + Creación local + Inspector Outbox (`1:45 - 2:30`) | ~2:00 |
| **Carlos** | **Sincronización y Concurrencia** | Patrón Outbox idempotente y limitaciones de LWW/IndexedDB (`1:15 - 1:45`, `4:30 - 4:55`) | Demo Red 503 + Prueba adversa LWW vs. Optimistic Locking 409 (`2:30 - 3:45`) | ~2:00 |
| **Angel** | **Métricas, QA y Decisión Final** | Síntesis de limitaciones y decisión arquitectónica final (`4:55 - 6:00`) | Ejecución y lectura de `experiments/run_experiments.js` en consola (`3:45 - 4:30`) | ~1:50 |

---

## 0:00 - 1:15 | 1. Problema, Alternativas y Decisión Inicial *(Paulo — Teórico)*
- **Presentación:** Grupo y temática **02 | Aplicaciones Local-First y Offline-First**.
- **Problema y restricciones:** **TecniRuta Servicios S.A.S.**, técnicos rurales con tabletas económicas y sin señal estable; presupuesto limitado y cortes frecuentes de red.
- **Alternativas evaluadas:**
  - *Web Cloud-First:* falla sin conectividad.
  - *App Nativa + Firebase:* mayor costo de mantenimiento y dependencia de SDK/plataforma.
  - **PWA Local-First (IndexedDB + Service Worker):** funciona sin conexión, instala el *App Shell* y corre en cualquier navegador de tableta económica.
- **Decisión inicial:** PWA Local-First + estrategia **Last-Write-Wins (LWW)** por simplicidad inicial.

## 1:15 - 1:45 | 2. Fundamento de Sincronización *(Carlos — Teórico)*
- Explicación breve de cómo opera el núcleo: cada cambio se guarda primero en **IndexedDB** y se encola en un **Outbox** con `opId` único (idempotente para evitar duplicados ante reintentos).
- Transición a la demo en vivo mostrando la arquitectura funcionando.

---

## 1:45 - 4:30 | 3. ¿Qué comprobamos mediante los experimentos? *(Demo en vivo + métricas)*

### `1:45 - 2:30` | Bloque Práctico A: Operación 100% Offline *(Paulo — Práctico)*
1. Abrir `http://localhost:3000` (`?device=tablet-01`).
2. Activar **"Simular Modo Offline"**.
3. Crear una orden en **"Nueva Orden de Servicio"** -> mostrar que se guarda al instante en IndexedDB, actualiza los KPIs y aparece en la pestaña flotante **"Outbox (N) · Bitácora"**.

### `2:30 - 3:45` | Bloque Práctico B: Resiliencia y Prueba Adversa LWW vs. 409 *(Carlos — Práctico)*
1. Subir el *slider* de **Inestabilidad de red (503)** (o desactivar Offline) para mostrar cómo la cola Outbox retiene operaciones ante errores `503` y sincroniza automáticamente al estabilizarse la red.
2. Abrir una segunda pestaña (`?device=tablet-02` o desde `+ Abrir otra tablet`).
3. **Prueba adversa en modo `LWW`:** editar `ORD-001` mediante el **slide-over accesible ("Editar orden")** en ambas tablets offline y sincronizar -> mostrar el aviso y registro en bitácora de sobrescritura silenciosa.
4. Cambiar a **`Optimistic Locking / 409`**, repetir la edición concurrente -> mostrar la bandeja de **Conflictos detectados (HTTP 409)** donde se conservan ambas versiones y el técnico elige **Conservar Local** o **Aceptar Servidor**.

### `3:45 - 4:30` | Bloque Práctico C: Evidencia Cuantitativa en Consola *(Angel — Práctico)*
- Ejecutar `node experiments/run_experiments.js` en terminal y explicar los resultados:
  - **Exp 1 (Offline + Sync):** `1.08 ms` escritura local, `20.41 ms` sincronización, `0%` pérdida de datos.
  - **Exp 2 (Concurrencia):** LWW pierde datos silenciosamente; Optimistic Locking detecta `409` y preserva ambas versiones.
  - **Exp 3 (Red inestable + Idempotencia):** 200 operaciones con 40% fallos `503` -> `9` reintentos, `20` duplicados ignorados por `opId`, `0` duplicados finales en `506.81 ms`.

---

## 4:30 - 4:55 | 4. ¿Qué limitaciones encontramos? *(Carlos — Teórico)*
- **LWW es riesgoso** cuando dos técnicos editan la misma orden offline porque sobrescribe trabajo de campo sin avisar.
- **Almacenamiento del navegador (IndexedDB):** el sistema operativo puede limpiar datos si falta espacio; por eso se incorporó el botón **"Exportar JSON"** como respaldo local.

## 4:55 - 6:00 | 5. ¿Qué decisión tomaríamos finalmente? *(Angel — Teórico)*
- Mantener **PWA Local-First + cola `outbox` idempotente (`opId`)**.
- **Migrar de LWW a Optimistic Locking (HTTP 409)** con resolución simple en UI (conservar local o aceptar servidor, evitando *merges* complejos que generen cuellos de botella en campo).
- **Cierre:** elegir una arquitectura no es usar lo más complejo, sino validar con evidencia qué resuelve las restricciones reales.
