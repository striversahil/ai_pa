// Minimal on-demand route optimizer for Founder OS field visits.
// POST /optimize { matrix: number[][], startIndex?: number }
// Returns nearest-neighbour + 2-opt open path order. Zero dependencies.
import { createServer } from 'node:http';

function solveRouteOrder(matrix, start = 0) {
  const n = matrix.length;
  if (n <= 1) return [start];
  const unvisited = new Set();
  for (let i = 0; i < n; i++) if (i !== start) unvisited.add(i);
  const order = [start];
  let cur = start;
  while (unvisited.size) {
    let best = -1;
    let bestCost = Number.POSITIVE_INFINITY;
    for (const idx of unvisited) {
      const raw = Number(matrix[cur]?.[idx]);
      const c = Number.isFinite(raw) ? raw : Number.POSITIVE_INFINITY;
      if (c < bestCost) { bestCost = c; best = idx; }
    }
    if (best < 0) break;
    order.push(best);
    unvisited.delete(best);
    cur = best;
  }
  const costOf = (ord) => {
    let total = 0;
    for (let i = 0; i < ord.length - 1; i++) {
      const c = Number(matrix[ord[i]]?.[ord[i + 1]]);
      if (!Number.isFinite(c)) return Number.POSITIVE_INFINITY;
      total += c;
    }
    return total;
  };
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 60) {
    improved = false;
    let base = costOf(order);
    for (let i = 1; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const candidate = [
          ...order.slice(0, i),
          ...order.slice(i, j + 1).reverse(),
          ...order.slice(j + 1),
        ];
        const cost = costOf(candidate);
        if (cost + 1e-6 < base) {
          order.splice(0, order.length, ...candidate);
          base = cost;
          improved = true;
        }
      }
    }
  }
  return order;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 2_000_000) reject(new Error('body too large'));
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

const port = Number(process.env.PORT || 8080);
const server = createServer(async (req, res) => {
  const send = (status, payload) => {
    const body = JSON.stringify(payload);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
    res.end(body);
  };
  if (req.method === 'GET' && req.url === '/health') return send(200, { ok: true });
  if (req.method !== 'POST' || req.url !== '/optimize') return send(404, { error: 'not found' });
  try {
    const body = await readJson(req);
    const matrix = body?.matrix;
    if (!Array.isArray(matrix) || !matrix.length || !matrix.every((row) => Array.isArray(row) && row.length === matrix.length)) {
      return send(400, { error: 'matrix must be a square 2D array' });
    }
    const startIndex = Number.isInteger(body.startIndex) ? body.startIndex : 0;
    if (startIndex < 0 || startIndex >= matrix.length) return send(400, { error: 'startIndex out of range' });
    const order = solveRouteOrder(matrix, startIndex);
    return send(200, { ok: true, order, provider: 'optimizer-container' });
  } catch (e) {
    return send(400, { error: String(e?.message || e) });
  }
});
server.listen(port, '0.0.0.0', () => {
  console.log(`optimizer listening on :${port}`);
});
