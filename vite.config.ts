import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';

let commit = 'unknown';
try { commit = execSync('git rev-parse --short HEAD').toString().trim(); } catch { /* not a git checkout */ }
export default defineConfig({
  server: { port: 5173, open: false },
  define: { __COMMIT__: JSON.stringify(commit) },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
