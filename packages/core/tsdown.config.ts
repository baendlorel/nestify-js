import { join } from 'node:path';
import { defineConfig } from 'tsdown';
// @ts-ignore
import { replacePlugin } from '../../scripts/replace.js';

const packDir = import.meta.dirname;
const root = join(packDir, '..', '..');

console.log('Using core/tsdown.config.ts');

export default defineConfig({
  cwd: packDir,
  entry: [{ index: join('src', 'index.ts') }],
  outDir: 'dist',
  format: ['esm', 'cjs'],
  deps: {
    neverBundle: ['node-cron', /^fastify/, /^@fastify/, /^@nestify\//],
  },
  tsconfig: join(root, 'tsconfig.build.json'),
  dts: { compilerOptions: { stripInternal: true } },
  sourcemap: false,
  alias: {
    '@core/': join(root, 'packages', 'core', 'src'),
    '@schema/': join(root, 'packages', 'schema', 'src'),
    '@swagger/': join(root, 'packages', 'swagger', 'src'),
    '@tests/': join(root, 'packages', 'tests'),
  },
  minify: false,
  plugins: [replacePlugin()],
});
