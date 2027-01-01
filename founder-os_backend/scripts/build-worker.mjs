/**
 * Worker build script.
 *
 * Bundles src/worker.ts into a single Cloudflare Worker JS file, redirecting
 * Node-bound modules to their worker-safe twins via an esbuild onResolve plugin
 * (so the Node source tree stays untouched and type-checked by tsc).
 *
 *   node scripts/build-worker.mjs          → dist-worker/worker.js
 */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// node-bound module → worker-safe twin. Keys are canonical module paths
// (e.g. "modules/queue/service") matched against the *resolved* file path so
// any relative import depth is caught.
const REDIRECTS = {
  'config': './src/config-worker.ts',
  'config/index': './src/config-worker.ts',
  'shared/logger': './src/shared/logger-worker.ts',
  'shared/prisma': './src/shared/prisma-d1.ts',
  'shared/sse': './src/shared/sse-worker.ts',
  'modules/queue/service': './src/modules/queue/service-worker.ts',
  'modules/automation/registry': './src/modules/automation/registry-worker.ts',
  'modules/whatsapp/rate-limit-store': './src/modules/whatsapp/rate-limit-store-worker.ts',
  'modules/google_sheets/service': './src/modules/google_sheets/service-worker.ts',
  'modules/scheduler/service': './src/modules/scheduler/service-worker.ts',
  'modules/whatsapp/controller': './src/modules/whatsapp/controller-worker.ts',
};

const resolvePlugin = {
  name: 'founder-worker-redirects',
  setup(build) {
    // Static WASM imports become Cloudflare CompiledWasm modules (wrangler
    // rules); keep them external and copy the binaries beside worker.js.
    build.onResolve({ filter: /\.wasm$/ }, (args) => {
      if (args.path.includes('zxing')) return { path: './zxing_reader.wasm', external: true };
      if (args.path.includes('pdfium')) return { path: './pdfium.wasm', external: true };
      return undefined;
    });
    build.onResolve({ filter: /.*/ }, (args) => {
      if (args.importer && !args.importer.includes('node_modules')) {
        // Absolute node built-ins used anywhere in our source → crypto shim / stub
        if (args.path === 'crypto' || args.path === 'node:crypto') {
          return { path: join(root, 'src/shared/crypto-worker.ts'), namespace: 'file' };
        }
        if (args.path === 'fs' || args.path === 'node:fs') {
          return { path: join(root, 'src/shared/empty-module.ts'), namespace: 'file' };
        }
        if (args.path === 'path' || args.path === 'node:path') {
          return { path: join(root, 'src/shared/empty-module.ts'), namespace: 'file' };
        }
        // Relative module redirect: match on the canonical suffix of the resolved path.
        if (args.path.startsWith('.') && args.resolveDir) {
          const candidate = join(args.resolveDir, args.path).replace(/\\/g, '/');
          const base = candidate.split('/src/')[1]?.replace(/\.ts$/, '');
          if (base) {
            for (const [from, to] of Object.entries(REDIRECTS)) {
              if (base === from || base.endsWith('/' + from)) {
                // Never redirect the worker twins themselves (e.g. controller-worker
                // importing ./controller would loop back onto itself).
                if (args.importer.includes(to.replace('./src/', '').replace('.ts', ''))) {
                  return undefined;
                }
                return { path: join(root, to), namespace: 'file' };
              }
            }
          }
        }
      }
      return undefined;
    });
  },
};

// Node-side scripts (smoke/e2e) import worker.js and need WebAssembly.Module
// values, not static .wasm imports Node cannot load. Inline those bytes only
// for the Node bundle; the Cloudflare bundle keeps real CompiledWasm imports.
const inlineWasmPlugin = {
  name: 'founder-node-wasm',
  setup(build) {
    build.onResolve({ filter: /\.wasm$/ }, (args) => ({ path: args.path, namespace: 'wasm-inline' }));
    build.onLoad({ filter: /.*/, namespace: 'wasm-inline' }, (args) => {
      const file = args.path.includes('zxing')
        ? join(root, 'node_modules', 'zxing-wasm', 'dist', 'reader', 'zxing_reader.wasm')
        : join(root, 'node_modules', '@embedpdf', 'pdfium', 'dist', 'pdfium.wasm');
      const b64 = readFileSync(file).toString('base64');
      return { contents: `const b=Buffer.from(${JSON.stringify(b64)},'base64'); export default new WebAssembly.Module(b);`, loader: 'js' };
    });
  },
};

// Stub for node built-ins that may be referenced by our source at import time.
writeFileSync(join(root, 'src/shared/empty-module.ts'), 'export default {};\nexport const existsSync = () => false;\n');

mkdirSync(join(root, 'dist-worker'), { recursive: true });

const common = {
  entryPoints: [join(root, 'src/worker.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  external: ['__STATIC_CONTENT_MANIFEST', 'node:async_hooks'],
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  logLevel: 'info',
};

const worker = await build({
  ...common,
  outfile: join(root, 'dist-worker/worker-cloudflare.js'),
  plugins: [resolvePlugin],
});
if (worker.errors.length) process.exit(1);
copyFileSync(join(root, 'node_modules', '@embedpdf', 'pdfium', 'dist', 'pdfium.wasm'), join(root, 'dist-worker', 'pdfium.wasm'));
copyFileSync(join(root, 'node_modules', 'zxing-wasm', 'dist', 'reader', 'zxing_reader.wasm'), join(root, 'dist-worker', 'zxing_reader.wasm'));

const node = await build({
  ...common,
  outfile: join(root, 'dist-worker/worker.js'),
  plugins: [inlineWasmPlugin, resolvePlugin],
});
if (node.errors.length) process.exit(1);
console.log('Worker bundles written to dist-worker/worker-cloudflare.js (Cloudflare) and dist-worker/worker.js (Node smoke)');