# Diagramas de Arquitectura y Sincronización

## 1. Arquitectura Local-First (TecniRuta Servicios S.A.S.)

```mermaid
flowchart LR
    T1["Tablet Técnico A (PWA)"] -->|Lee/Escribe| IDB1["IndexedDB + Cola Outbox"]
    T2["Tablet Técnico B (PWA)"] -->|Lee/Escribe| IDB2["IndexedDB + Cola Outbox"]
    SW["Service Worker (Cache App Shell)"] -.->|Sirve UI Offline| T1
    SW -.->|Sirve UI Offline| T2

    IDB1 -->|"POST /api/sync (al reconectar)"| API["Servidor Node.js (poc/server.js)"]
    IDB2 -->|"POST /api/sync (al reconectar)"| API
    API -->|Persiste| DB["Base de Datos (db.json)"]
```

## 2. Flujo de Operación Offline y Sincronización

```mermaid
flowchart TD
    A["Técnico crea o edita orden"] --> B["Guardar en IndexedDB local"]
    B --> C["Encolar operación con opId UUID en Outbox"]
    C --> D{"¿Hay conectividad?"}
    D -->|No| E["Seguir trabajando offline"]
    D -->|Sí| F["Enviar lote a POST /api/sync"]
    F --> G{"¿Respuesta HTTP?"}
    G -->|503 / Error red| H["Mantener en Outbox y reintentar"]
    G -->|200 OK| I["Eliminar opId de Outbox"]
    G -->|409 Conflict| J["Mostrar bandeja de conflictos al técnico"]
```

## 3. Comparación de Conflictos: LWW (Inicial) vs Optimistic Locking (Reconsiderada)

```mermaid
sequenceDiagram
    participant A as Tablet A (v1)
    participant S as Servidor
    participant B as Tablet B (v1)

    Note over A,B: Ambos editan ORD-001 offline
    A->>S: POST /api/sync (baseVersion=1)
    S-->>A: 200 OK (ORD-001 ahora v2)

    alt Estrategia Inicial: LWW
        B->>S: POST /api/sync (baseVersion=1, timestamp más reciente)
        S-->>B: 200 OK (Sobrescribe cambio de A silenciosamente)
    else Estrategia Reconsiderada: Optimistic Locking
        B->>S: POST /api/sync (baseVersion=1)
        S-->>B: 409 Conflict (Entrega v2 del servidor + versión local)
    end
```
