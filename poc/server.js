const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 3000);
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function createSeedState() {
  const now = new Date().toISOString();
  return {
    config: {
      mode: 'lww', // 'lww' | 'optimistic'
      failRate: 0,
    },
    orders: [
      {
        id: 'ORD-001',
        client: 'Finca El Roble',
        equipment: 'Motobomba Diésel 5HP',
        diagnosis: 'Pendiente de revisión en campo',
        parts: '',
        notes: 'Cliente reporta baja presión al encender.',
        status: 'pendiente',
        version: 1,
        updatedAt: now,
        updatedBy: 'sistema',
      },
      {
        id: 'ORD-002',
        client: 'Cooperativa La Esperanza',
        equipment: 'Planta Eléctrica 12kW',
        diagnosis: 'Mantenimiento preventivo programado',
        parts: 'Filtro de aire, aceite 15W40',
        notes: 'Acceso por vía destapada.',
        status: 'pendiente',
        version: 1,
        updatedAt: now,
        updatedBy: 'sistema',
      },
      {
        id: 'ORD-003',
        client: 'Lácteos San Martín',
        equipment: 'Cuarto Frío 3HP',
        diagnosis: 'Revisión de termostato',
        parts: '',
        notes: 'Verificar empaque de puerta.',
        status: 'en_progreso',
        version: 1,
        updatedAt: now,
        updatedBy: 'sistema',
      },
    ],
    processedOps: {},
  };
}

function ensureDb() {
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const seed = createSeedState();
    fs.writeFileSync(DB_PATH, JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}

let db = ensureDb();

function saveDb() {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 5 * 1024 * 1024) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function handleSync(req, res, body) {
  const simulateFailHeader = req.headers['x-simulate-fail'] === 'true';
  if (simulateFailHeader || (db.config.failRate > 0 && Math.random() < db.config.failRate)) {
    return sendJson(res, 503, {
      error: 'SERVICE_UNAVAILABLE',
      message: 'Fallo simulado de conectividad en red rural.',
    });
  }

  const { deviceId = 'unknown', operations = [] } = body;
  if (!Array.isArray(operations)) {
    return sendJson(res, 400, { error: 'operations debe ser un arreglo' });
  }

  const applied = [];
  const duplicates = [];
  const conflicts = [];
  let silentOverwrites = 0;

  for (const op of operations) {
    const { opId, type, orderId, baseVersion = 1, clientTimestamp, payload = {} } = op;
    if (!opId || !type || !orderId) continue;

    if (db.processedOps[opId]) {
      duplicates.push({ opId, orderId, status: 'duplicate_ignored' });
      continue;
    }

    const idx = db.orders.findIndex((o) => o.id === orderId);

    if (type === 'create') {
      if (idx !== -1) {
        db.processedOps[opId] = { deviceId, at: new Date().toISOString(), status: 'duplicate_ignored' };
        duplicates.push({ opId, orderId, status: 'duplicate_ignored' });
        continue;
      }
      const newOrder = {
        id: orderId,
        client: payload.client || 'Cliente sin nombre',
        equipment: payload.equipment || 'Equipo general',
        diagnosis: payload.diagnosis || '',
        parts: payload.parts || '',
        notes: payload.notes || '',
        status: payload.status || 'pendiente',
        version: 1,
        updatedAt: clientTimestamp || new Date().toISOString(),
        updatedBy: deviceId,
      };
      db.orders.push(newOrder);
      db.processedOps[opId] = { deviceId, at: new Date().toISOString(), status: 'applied' };
      applied.push({ opId, orderId, version: newOrder.version, silentOverwrite: false });
      continue;
    }

    if (type === 'update') {
      if (idx === -1) {
        // Si no existe, se crea como recuperación
        const recovered = {
          id: orderId,
          client: payload.client || 'Cliente recuperado',
          equipment: payload.equipment || 'Equipo',
          diagnosis: payload.diagnosis || '',
          parts: payload.parts || '',
          notes: payload.notes || '',
          status: payload.status || 'pendiente',
          version: 1,
          updatedAt: clientTimestamp || new Date().toISOString(),
          updatedBy: deviceId,
        };
        db.orders.push(recovered);
        db.processedOps[opId] = { deviceId, at: new Date().toISOString(), status: 'applied' };
        applied.push({ opId, orderId, version: recovered.version, silentOverwrite: false });
        continue;
      }

      const existing = db.orders[idx];

      if (db.config.mode === 'optimistic' && existing.version !== baseVersion) {
        conflicts.push({
          opId,
          orderId,
          baseVersion,
          serverVersion: existing.version,
          serverOrder: existing,
          clientPayload: payload,
          clientTimestamp,
          deviceId,
        });
        continue;
      }

      // Modo LWW o actualización sin conflicto
      const isSilentOverwrite = db.config.mode === 'lww' && existing.version > baseVersion;
      if (isSilentOverwrite) silentOverwrites += 1;

      const updatedOrder = {
        ...existing,
        ...payload,
        id: existing.id,
        version: existing.version + 1,
        updatedAt: clientTimestamp || new Date().toISOString(),
        updatedBy: deviceId,
      };
      db.orders[idx] = updatedOrder;
      db.processedOps[opId] = { deviceId, at: new Date().toISOString(), status: 'applied' };
      applied.push({
        opId,
        orderId,
        version: updatedOrder.version,
        silentOverwrite: isSilentOverwrite,
      });
    }
  }

  saveDb();

  const statusCode = conflicts.length > 0 ? 409 : 200;
  return sendJson(res, statusCode, {
    mode: db.config.mode,
    applied,
    duplicates,
    conflicts,
    silentOverwrites,
    serverTime: new Date().toISOString(),
  });
}

function serveStatic(req, res, pathname) {
  let filePath = pathname === '/' ? '/index.html' : pathname;
  filePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, filePath);

  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not Found');
  }

  const ext = path.extname(fullPath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(fullPath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  try {
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        mode: db.config.mode,
        failRate: db.config.failRate,
        ordersCount: db.orders.length,
        processedOpsCount: Object.keys(db.processedOps).length,
      });
    }

    if (req.method === 'GET' && pathname === '/api/orders') {
      return sendJson(res, 200, {
        orders: db.orders,
        mode: db.config.mode,
        failRate: db.config.failRate,
        serverTime: new Date().toISOString(),
      });
    }

    if (req.method === 'POST' && pathname === '/api/config') {
      const body = await readBody(req);
      if (body.mode === 'lww' || body.mode === 'optimistic') {
        db.config.mode = body.mode;
      }
      if (typeof body.failRate === 'number' && body.failRate >= 0 && body.failRate <= 1) {
        db.config.failRate = body.failRate;
      }
      saveDb();
      return sendJson(res, 200, { ok: true, config: db.config });
    }

    if (req.method === 'POST' && pathname === '/api/reset') {
      db = createSeedState();
      saveDb();
      return sendJson(res, 200, { ok: true, ordersCount: db.orders.length, config: db.config });
    }

    if (req.method === 'POST' && pathname === '/api/sync') {
      const body = await readBody(req);
      return handleSync(req, res, body);
    }

    if (req.method === 'GET') {
      return serveStatic(req, res, pathname);
    }

    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
  } catch (err) {
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`[TecniRuta PoC] Servidor escuchando en http://127.0.0.1:${PORT}`);
  });
}

module.exports = { server };
