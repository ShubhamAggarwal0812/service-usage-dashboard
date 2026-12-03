import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
await build({
  absWorkingDir: root,
  entryPoints: ['worker/index.js'],
  outfile: 'dist/server/index.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  loader: { '.html': 'text', '.css': 'text' },
  plugins: [{
    name: 'browser-script-as-text',
    setup(bundle) {
      bundle.onResolve({ filter: /public\/app\.js$/ }, () => ({
        path: fileURLToPath(new URL('../public/app.js', import.meta.url)),
        namespace: 'browser-script',
      }));
      bundle.onLoad({ filter: /.*/, namespace: 'browser-script' }, async ({ path }) => ({
        contents: await readFile(path, 'utf8'),
        loader: 'text',
      }));
    },
  }],
});

await mkdir(new URL('../dist/.openai/', import.meta.url), { recursive: true });
await copyFile(new URL('../.openai/hosting.json', import.meta.url),
  new URL('../dist/.openai/hosting.json', import.meta.url));
