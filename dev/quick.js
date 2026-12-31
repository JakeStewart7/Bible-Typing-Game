import { build } from 'vite';

await build({
  logLevel: 'warn',
  define: { 'import.meta.env.DEV': 'true' },
  build: { write: false, minify: false, reportCompressedSize: false }
});
console.log('App bundled successfully in memory.');
