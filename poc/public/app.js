const urlParams = new URLSearchParams(window.location.search);
let currentDevice = urlParams.get('device') || 'tablet-01';
let simulatedOffline = false;
let dbInstance = null;

const deviceSelect = document.getElementById('deviceSelect');
const modeSelect = document.getElementById('modeSelect');
const offlineToggle = document.getElementById('offlineToggle');
const netBadge = document.getElementById('netBadge');
const queueBadge = document.getElementById('queueBadge');
const storageBadge = document.getElementById('storageBadge');
const deviceLabel = document.getElementById('deviceLabel');
const ordersList = document.getElementById('ordersList');
const logBox = document.getElementById('logBox');
const conflictsSection = document.getElementById('conflictsSection');
const conflictsList = document.getElementById('conflictsList');

deviceSelect.value = currentDevice;
deviceLabel.textContent = currentDevice;

function log(msg) {
  const time = new Date().toLocaleTimeString();
  const div = document.createElement('div');
  div.className = 'log-entry';
  div.textContent = `[${time}] ${msg}`;
  logBox.prepend(div);
}

function isOffline() {
  return simulatedOffline || !navigator.onLine;
}

function updateNetworkUI() {
  if (isOffline()) {
    netBadge.textContent = simulatedOffline ? 'OFFLINE (Simulado)' : 'OFFLINE (Sin red)';
    netBadge.className = 'badge badge-offline';
  } else {
    netBadge.textContent = 'ONLINE';
    netBadge.className = 'badge badge-online';
  }
}

function openDeviceDB(deviceId) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(`tecniruta_${deviceId}`, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('orders')) {
        db.createObjectStore('orders', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('outbox')) {
        db.createObjectStore('outbox', { keyPath: 'opId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const tx = dbInstance.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(storeName, value) {
  return new Promise((resolve, reject) => {
    const tx = dbInstance.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function idbDelete(storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = dbInstance.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function idbClear(storeName) {
  return new Promise((resolve, reject) => {
    const tx = dbInstance.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function updateStorageEstimate() {
  if (navigator.storage && navigator.storage.estimate) {
    const est = await navigator.storage.estimate();
    const usedKB = ((est.usage || 0) / 1024).toFixed(1);
    const quotaMB = ((est.quota || 0) / (1024 * 1024)).toFixed(0);
    storageBadge.textContent = `Uso local: ${usedKB} KB / ${quotaMB} MB`;
  }
}

async function render() {
  const [orders, outbox] = await Promise.all([idbGetAll('orders'), idbGetAll('outbox')]);
  queueBadge.textContent = `Cola: ${outbox.length} pendientes`;
  ordersList.innerHTML = '';

  orders.sort((a, b) => a.id.localeCompare(b.id)).forEach((o) => {
    const el = document.createElement('div');
    el.className = 'order-item';
    el.innerHTML = `
      <div class="order-header">
        <span>${o.id} — ${o.client}</span>
        <span>v${o.version}</span>
      </div>
      <div class="order-meta">Equipo: ${o.equipment} | Estado: <strong>${o.status}</strong></div>
      <div>Diagnóstico: ${o.diagnosis || 'Sin diagnóstico'}</div>
      <div>Repuestos: ${o.parts || 'Ninguno'}</div>
      <div class="order-meta">Última edición: ${o.updatedBy}</div>
      <button class="btn btn-secondary" data-edit="${o.id}">Editar diagnóstico/estado</button>
    `;
    el.querySelector('[data-edit]').addEventListener('click', () => editOrder(o));
    ordersList.appendChild(el);
  });

  await updateStorageEstimate();
}

async function editOrder(order) {
  const newDiag = prompt(`Nuevo diagnóstico para ${order.id}:`, order.diagnosis);
  if (newDiag === null) return;
  const newStatus = prompt('Estado (pendiente | en_progreso | completada):', order.status) || order.status;

  const updated = {
    ...order,
    diagnosis: newDiag,
    status: newStatus,
    updatedAt: new Date().toISOString(),
    updatedBy: currentDevice,
  };

  await idbPut('orders', updated);
  await idbPut('outbox', {
    opId: crypto.randomUUID(),
    type: 'update',
    orderId: order.id,
    baseVersion: order.version,
    clientTimestamp: updated.updatedAt,
    payload: {
      diagnosis: newDiag,
      status: newStatus,
    },
  });

  log(`Orden ${order.id} editada localmente (en cola outbox).`);
  await render();
}

async function pullFromServer() {
  if (isOffline()) return;
  try {
    const res = await fetch('/api/orders');
    if (!res.ok) return;
    const data = await res.json();
    modeSelect.value = data.mode;
    for (const order of data.orders) {
      await idbPut('orders', order);
    }
    await render();
  } catch {
    log('No se pudo contactar al servidor al descargar estado inicial.');
  }
}

function renderConflicts(conflicts) {
  if (!conflicts || conflicts.length === 0) {
    conflictsSection.classList.add('hidden');
    conflictsList.innerHTML = '';
    return;
  }
  conflictsSection.classList.remove('hidden');
  conflictsList.innerHTML = '';

  conflicts.forEach((c) => {
    const div = document.createElement('div');
    div.className = 'conflict-item';
    div.innerHTML = `
      <strong>Orden ${c.orderId}</strong> (Base v${c.baseVersion} vs Servidor v${c.serverVersion})
      <div class="conflict-diff">
        <div>
          <strong>Versión Servidor (${c.serverOrder.updatedBy}):</strong><br/>
          Diagnóstico: ${c.serverOrder.diagnosis}<br/>
          Estado: ${c.serverOrder.status}
        </div>
        <div>
          <strong>Tu Versión Local (${c.deviceId}):</strong><br/>
          Diagnóstico: ${c.clientPayload.diagnosis ?? '(sin cambio)'}<br/>
          Estado: ${c.clientPayload.status ?? '(sin cambio)'}
        </div>
      </div>
      <div class="actions-group">
        <button class="btn btn-primary" data-keep-local>Conservar Local (Forzar v${c.serverVersion + 1})</button>
        <button class="btn btn-secondary" data-keep-server>Aceptar Servidor</button>
      </div>
    `;

    div.querySelector('[data-keep-local]').addEventListener('click', async () => {
      await idbPut('outbox', {
        opId: crypto.randomUUID(),
        type: 'update',
        orderId: c.orderId,
        baseVersion: c.serverVersion,
        clientTimestamp: new Date().toISOString(),
        payload: c.clientPayload,
      });
      await idbDelete('outbox', c.opId);
      log(`Conflicto ${c.orderId} resuelto a favor de versión local.`);
      renderConflicts([]);
      await syncNow();
    });

    div.querySelector('[data-keep-server]').addEventListener('click', async () => {
      await idbPut('orders', c.serverOrder);
      await idbDelete('outbox', c.opId);
      log(`Conflicto ${c.orderId} resuelto aceptando versión del servidor.`);
      renderConflicts([]);
      await render();
    });

    conflictsList.appendChild(div);
  });
}

async function syncNow() {
  if (isOffline()) {
    log('Sin conexión: las operaciones permanecen seguras en IndexedDB.');
    return;
  }
  const outbox = await idbGetAll('outbox');
  if (outbox.length === 0) {
    await pullFromServer();
    log('Cola vacía. Estado actualizado desde el servidor.');
    return;
  }

  try {
    const res = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: currentDevice, operations: outbox }),
    });
    const data = await res.json();

    if (res.status === 503) {
      log('Error 503 del servidor (red rural inestable). Se reintentará luego.');
      return;
    }

    for (const item of [...(data.applied || []), ...(data.duplicates || [])]) {
      await idbDelete('outbox', item.opId);
    }

    if (data.silentOverwrites > 0) {
      log(`ALERTA LWW: ${data.silentOverwrites} cambio(s) sobrescritos silenciosamente.`);
    }

    if (data.conflicts && data.conflicts.length > 0) {
      log(`CONFLICTO 409: ${data.conflicts.length} orden(es) requieren resolución manual.`);
      renderConflicts(data.conflicts);
    } else {
      renderConflicts([]);
      log(`Sincronización exitosa: ${data.applied.length} aplicadas, ${data.duplicates.length} duplicadas ignoradas.`);
    }

    await pullFromServer();
  } catch {
    log('Fallo de red durante sincronización. Operaciones retenidas en cola.');
  }
}

document.getElementById('orderForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = `ORD-${Date.now().toString().slice(-4)}`;
  const now = new Date().toISOString();
  const order = {
    id,
    client: document.getElementById('clientInput').value.trim(),
    equipment: document.getElementById('equipmentInput').value.trim(),
    diagnosis: document.getElementById('diagnosisInput').value.trim(),
    parts: document.getElementById('partsInput').value.trim(),
    notes: '',
    status: 'pendiente',
    version: 1,
    updatedAt: now,
    updatedBy: currentDevice,
  };

  await idbPut('orders', order);
  await idbPut('outbox', {
    opId: crypto.randomUUID(),
    type: 'create',
    orderId: id,
    baseVersion: 1,
    clientTimestamp: now,
    payload: order,
  });

  e.target.reset();
  log(`Orden ${id} creada localmente en IndexedDB.`);
  await render();
});

deviceSelect.addEventListener('change', async () => {
  currentDevice = deviceSelect.value;
  deviceLabel.textContent = currentDevice;
  dbInstance = await openDeviceDB(currentDevice);
  log(`Cambiado a dispositivo ${currentDevice}.`);
  await pullFromServer();
  await render();
});

modeSelect.addEventListener('change', async () => {
  if (isOffline()) {
    log('Conéctate para cambiar la estrategia del servidor.');
    return;
  }
  await fetch('/api/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: modeSelect.value }),
  });
  log(`Estrategia del servidor cambiada a: ${modeSelect.value.toUpperCase()}`);
});

offlineToggle.addEventListener('change', async () => {
  simulatedOffline = offlineToggle.checked;
  updateNetworkUI();
  log(simulatedOffline ? 'Modo Offline simulado ACTIVADO.' : 'Modo Offline simulado DESACTIVADO.');
  if (!isOffline()) {
    await syncNow();
  }
});

document.getElementById('syncBtn').addEventListener('click', syncNow);

document.getElementById('exportBtn').addEventListener('click', async () => {
  const [orders, outbox] = await Promise.all([idbGetAll('orders'), idbGetAll('outbox')]);
  const blob = new Blob([JSON.stringify({ device: currentDevice, orders, outbox }, null, 2)], {
    type: 'application/json',
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `respaldo-${currentDevice}.json`;
  a.click();
  log('Respaldo local JSON exportado.');
});

document.getElementById('resetBtn').addEventListener('click', async () => {
  if (!isOffline()) {
    await fetch('/api/reset', { method: 'POST' });
  }
  await idbClear('orders');
  await idbClear('outbox');
  renderConflicts([]);
  await pullFromServer();
  await render();
  log('Base de datos reiniciada.');
});

window.addEventListener('online', () => {
  updateNetworkUI();
  syncNow();
});
window.addEventListener('offline', updateNetworkUI);

(async function init() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  dbInstance = await openDeviceDB(currentDevice);
  updateNetworkUI();
  await pullFromServer();
  await render();
  log(`App lista en dispositivo ${currentDevice}.`);
})();
