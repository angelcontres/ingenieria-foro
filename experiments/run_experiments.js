const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');

const TEST_PORT = 3099;
const TEST_DB_PATH = path.join(__dirname, 'results', 'test-db.json');
process.env.PORT = String(TEST_PORT);
process.env.DB_PATH = TEST_DB_PATH;

const { server } = require('../poc/server');

const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

async function api(method, endpoint, body) {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runExperiment1() {
  await api('POST', '/api/reset');
  const t0 = performance.now();

  // Simular trabajo 100% offline: 10 creaciones + 2 ediciones en cola local
  const outbox = [];
  for (let i = 1; i <= 10; i++) {
    outbox.push({
      opId: crypto.randomUUID(),
      type: 'create',
      orderId: `ORD-EXP1-${i}`,
      baseVersion: 1,
      clientTimestamp: new Date().toISOString(),
      payload: {
        client: `Cliente Rural ${i}`,
        equipment: `Equipo ${i}`,
        diagnosis: 'Diagnóstico offline',
        parts: 'Kit básico',
        status: 'pendiente',
      },
    });
  }
  outbox.push({
    opId: crypto.randomUUID(),
    type: 'update',
    orderId: 'ORD-001',
    baseVersion: 1,
    clientTimestamp: new Date().toISOString(),
    payload: { diagnosis: 'Inyector obstruido (editado offline)', status: 'en_progreso' },
  });
  outbox.push({
    opId: crypto.randomUUID(),
    type: 'update',
    orderId: 'ORD-002',
    baseVersion: 1,
    clientTimestamp: new Date().toISOString(),
    payload: { diagnosis: 'Cambio de aceite completado', status: 'completada' },
  });

  const localQueueTimeMs = performance.now() - t0;

  // Reconexión y sincronización en lote
  const tSync0 = performance.now();
  const syncRes = await api('POST', '/api/sync', {
    deviceId: 'tablet-01',
    operations: outbox,
  });
  const syncTimeMs = performance.now() - tSync0;

  const health = await api('GET', '/api/health');

  return {
    opsQueued: outbox.length,
    localQueueTimeMs: Number(localQueueTimeMs.toFixed(2)),
    syncStatus: syncRes.status,
    syncTimeMs: Number(syncTimeMs.toFixed(2)),
    appliedCount: syncRes.data.applied.length,
    totalOrdersOnServer: health.data.ordersCount,
    dataLossPct: syncRes.data.applied.length === outbox.length ? 0 : 100,
  };
}

async function runExperiment2() {
  // Parte 2A: Modo inicial LWW
  await api('POST', '/api/reset');
  await api('POST', '/api/config', { mode: 'lww', failRate: 0 });

  const opA = {
    opId: crypto.randomUUID(),
    type: 'update',
    orderId: 'ORD-001',
    baseVersion: 1,
    clientTimestamp: new Date(Date.now() - 5000).toISOString(),
    payload: { diagnosis: 'Diagnóstico Técnico A: Bomba dañada', parts: 'Sello mecánico' },
  };
  const opB = {
    opId: crypto.randomUUID(),
    type: 'update',
    orderId: 'ORD-001',
    baseVersion: 1,
    clientTimestamp: new Date().toISOString(),
    payload: { diagnosis: 'Diagnóstico Técnico B: Solo falta combustible', status: 'completada' },
  };

  const resA_LWW = await api('POST', '/api/sync', { deviceId: 'tablet-01', operations: [opA] });
  const resB_LWW = await api('POST', '/api/sync', { deviceId: 'tablet-02', operations: [opB] });
  const ordersLWW = await api('GET', '/api/orders');
  const finalOrdLWW = ordersLWW.data.orders.find((o) => o.id === 'ORD-001');

  // Parte 2B: Modo reconsiderado Optimistic Locking (409)
  await api('POST', '/api/reset');
  await api('POST', '/api/config', { mode: 'optimistic', failRate: 0 });

  const opA2 = { ...opA, opId: crypto.randomUUID() };
  const opB2 = { ...opB, opId: crypto.randomUUID() };

  const resA_Opt = await api('POST', '/api/sync', { deviceId: 'tablet-01', operations: [opA2] });
  const resB_Opt = await api('POST', '/api/sync', { deviceId: 'tablet-02', operations: [opB2] });

  return {
    lww: {
      resAStatus: resA_LWW.status,
      resBStatus: resB_LWW.status,
      silentOverwrites: resB_LWW.data.silentOverwrites,
      finalDiagnosis: finalOrdLWW.diagnosis,
      lostTechnicianAData: finalOrdLWW.diagnosis !== opA.payload.diagnosis,
    },
    optimistic: {
      resAStatus: resA_Opt.status,
      resBStatus: resB_Opt.status,
      conflictsDetected: resB_Opt.data.conflicts.length,
      preservedServerDiagnosis: resB_Opt.data.conflicts[0]?.serverOrder?.diagnosis || '',
      preservedClientDiagnosis: resB_Opt.data.conflicts[0]?.clientPayload?.diagnosis || '',
    },
  };
}

async function runExperiment3() {
  await api('POST', '/api/reset');
  await api('POST', '/api/config', { mode: 'optimistic', failRate: 0.4 });

  const totalOps = 200;
  const batchSize = 20;
  const ops = [];
  for (let i = 1; i <= totalOps; i++) {
    ops.push({
      opId: crypto.randomUUID(),
      type: 'create',
      orderId: `ORD-STRESS-${i}`,
      baseVersion: 1,
      clientTimestamp: new Date().toISOString(),
      payload: {
        client: `Finca ${i}`,
        equipment: 'Sistema Riego',
        diagnosis: 'Mantenimiento masivo',
        status: 'pendiente',
      },
    });
  }

  let retries = 0;
  let failed503 = 0;
  let duplicatesIgnored = 0;
  const t0 = performance.now();

  for (let i = 0; i < ops.length; i += batchSize) {
    const batch = ops.slice(i, i + batchSize);
    let done = false;
    while (!done) {
      const res = await api('POST', '/api/sync', { deviceId: 'tablet-01', operations: batch });
      if (res.status === 503) {
        failed503 += 1;
        retries += 1;
        await sleep(20);
      } else {
        done = true;
        // Reenvío deliberado del primer lote para comprobar idempotencia
        if (i === 0) {
          let dupDone = false;
          while (!dupDone) {
            const dupRes = await api('POST', '/api/sync', { deviceId: 'tablet-01', operations: batch });
            if (dupRes.status === 503) {
              failed503 += 1;
              retries += 1;
              await sleep(20);
            } else {
              duplicatesIgnored += dupRes.data.duplicates.length;
              dupDone = true;
            }
          }
        }
      }
    }
  }

  const totalTimeMs = performance.now() - t0;
  await api('POST', '/api/config', { mode: 'optimistic', failRate: 0 });
  const health = await api('GET', '/api/health');
  const dbSizeKB = (fs.statSync(TEST_DB_PATH).size / 1024).toFixed(2);

  return {
    totalOps,
    batchSize,
    failed503,
    retries,
    duplicatesIgnored,
    finalOrdersCount: health.data.ordersCount, // 3 semilla + 200 nuevas = 203
    totalTimeMs: Number(totalTimeMs.toFixed(2)),
    dbSizeKB: Number(dbSizeKB),
  };
}

async function main() {
  await new Promise((resolve) => server.listen(TEST_PORT, '127.0.0.1', resolve));
  try {
    const exp1 = await runExperiment1();
    const exp2 = await runExperiment2();
    const exp3 = await runExperiment3();

    const md = `# Evidencias Experimentales — TecniRuta Local-First

Fecha de ejecución: ${new Date().toISOString()}

## Experimento 1: Operación Offline y Sincronización en Lote
- Operaciones encoladas offline: **${exp1.opsQueued}** (10 creaciones, 2 actualizaciones)
- Tiempo de encolado local: **${exp1.localQueueTimeMs} ms**
- Estado HTTP de sincronización: **${exp1.syncStatus}**
- Tiempo total de sincronización: **${exp1.syncTimeMs} ms**
- Operaciones aplicadas en servidor: **${exp1.appliedCount}/${exp1.opsQueued}**
- Órdenes totales en servidor: **${exp1.totalOrdersOnServer}**
- Pérdida de datos: **${exp1.dataLossPct}%**

## Experimento 2 (Situación Adversa): Conflicto Concurrente entre 2 Dispositivos Offline
### 2A. Estrategia Inicial: Last-Write-Wins (LWW)
- Respuesta Dispositivo A: **HTTP ${exp2.lww.resAStatus}**
- Respuesta Dispositivo B: **HTTP ${exp2.lww.resBStatus}**
- Sobrescrituras silenciosas detectadas: **${exp2.lww.silentOverwrites}**
- Diagnóstico final guardado: \`${exp2.lww.finalDiagnosis}\`
- ¿Se perdió el diagnóstico del Técnico A sin aviso?: **${exp2.lww.lostTechnicianAData ? 'SÍ (Pérdida silenciosa)' : 'NO'}**

### 2B. Estrategia Reconsiderada: Optimistic Locking (HTTP 409)
- Respuesta Dispositivo A: **HTTP ${exp2.optimistic.resAStatus}**
- Respuesta Dispositivo B: **HTTP ${exp2.optimistic.resBStatus}**
- Conflictos detectados y retenidos para resolución: **${exp2.optimistic.conflictsDetected}**
- Diagnóstico preservado en servidor (Técnico A): \`${exp2.optimistic.preservedServerDiagnosis}\`
- Diagnóstico preservado en cliente (Técnico B): \`${exp2.optimistic.preservedClientDiagnosis}\`

## Experimento 3 (Situación Adversa): Red Intermitente (40% fallos 503) y Cola de 200 Operaciones
- Operaciones totales encoladas: **${exp3.totalOps}** (lotes de ${exp3.batchSize})
- Fallos HTTP 503 simulados: **${exp3.failed503}**
- Reintentos ejecutados: **${exp3.retries}**
- Duplicados ignorados por idempotencia (\`opId\`): **${exp3.duplicatesIgnored}**
- Órdenes finales en servidor: **${exp3.finalOrdersCount}** (3 semilla + 200 nuevas = 0 duplicados)
- Tiempo total de sincronización con fallos: **${exp3.totalTimeMs} ms**
- Tamaño final de la base de datos JSON: **${exp3.dbSizeKB} KB**
`;

    fs.mkdirSync(path.join(__dirname, 'results'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, 'results', 'evidencias.md'), md, 'utf8');
    console.log('Experimentos completados con éxito:');
    console.log(JSON.stringify({ exp1, exp2, exp3 }, null, 2));

    // Aserciones mínimas
    if (exp1.dataLossPct !== 0) throw new Error('Exp1 falló: pérdida de datos');
    if (exp2.lww.silentOverwrites < 1) throw new Error('Exp2A falló: no detectó sobrescritura LWW');
    if (exp2.optimistic.resBStatus !== 409 || exp2.optimistic.conflictsDetected < 1) {
      throw new Error('Exp2B falló: no detectó conflicto 409');
    }
    if (exp3.finalOrdersCount !== 203 || exp3.duplicatesIgnored < 20) {
      throw new Error('Exp3 falló: conteo final o idempotencia incorrectos');
    }
  } finally {
    server.close();
    if (fs.existsSync(TEST_DB_PATH)) {
      fs.unlinkSync(TEST_DB_PATH);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
