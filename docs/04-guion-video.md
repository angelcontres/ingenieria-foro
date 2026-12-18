# Guion del Video Obligatorio (6 minutos)

**Duración objetivo:** 6:00 minutos (dentro del rango obligatorio de 5 a 8 minutos).

---

## 0:00 - 0:45 | 1. ¿Qué problema intentamos resolver?
- Presentación del grupo y temática: **02 | Aplicaciones Local-First y Offline-First**.
- Escenario: **TecniRuta Servicios S.A.S.**, técnicos rurales con tabletas económicas y sin señal estable.
- Restricciones: presupuesto limitado, dispositivos modestos y cortes frecuentes de red.

## 0:45 - 1:45 | 2. ¿Qué alternativas consideramos y por qué? / 3. ¿Qué decisión tomamos inicialmente?
- Comparación breve: Web Cloud-First (falla offline) vs App Nativa + Firebase (costos/dependencia) vs **PWA Local-First con IndexedDB y Service Worker**.
- Decisión inicial: PWA Local-First + estrategia **Last-Write-Wins (LWW)** por simplicidad.

## 1:45 - 4:30 | 4. ¿Qué comprobamos mediante los experimentos? (Demo en vivo + métricas)
- **Demo rápida en navegador:** Abrir `http://localhost:3000` en dos pestañas (`?device=tablet-01` y `?device=tablet-02`).
  1. Activar **"Simular Modo Offline"** en `tablet-01`, crear una orden y mostrar que se guarda al instante en IndexedDB y sube la cola pendiente.
  2. Desactivar Offline y mostrar cómo sincroniza automáticamente.
  3. **Prueba adversa (Conflicto):** En modo `LWW`, editar `ORD-001` en ambas pestañas offline y sincronizar -> mostrar la alerta de sobrescritura silenciosa.
  4. Cambiar a **`Optimistic Locking / 409`**, repetir la edición concurrente -> mostrar la bandeja de **Conflicto HTTP 409** donde se conservan ambas versiones.
- Mostrar en consola `node experiments/run_experiments.js` con las métricas:
  - Exp 1: `1.08 ms` local, `20.41 ms` sync, `0%` pérdida.
  - Exp 2: LWW pierde datos silenciosamente; Optimistic detecta `409`.
  - Exp 3: 200 ops con 40% fallos `503` -> `9` reintentos, `20` duplicados ignorados, `0` duplicados finales en `506.81 ms`.

## 4:30 - 5:15 | 5. ¿Qué limitaciones encontramos?
- LWW es peligroso cuando dos técnicos editan la misma orden offline.
- El almacenamiento del navegador (IndexedDB) puede ser limpiado por el sistema si falta espacio (por eso añadimos el botón de respaldo JSON).

## 5:15 - 6:00 | 6. ¿Qué decisión tomaríamos finalmente?
- Mantener PWA Local-First + cola `outbox` idempotente (`opId`).
- **Cambiar LWW por Optimistic Locking (HTTP 409)** con resolución en UI.
- Cierre con la reflexión: elegir una arquitectura no es usar lo más complejo, sino validar con evidencia qué resuelve las restricciones reales.
