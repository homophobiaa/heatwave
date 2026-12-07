import { defineConfig, type Plugin } from 'vite';
import { execSync } from 'node:child_process';

let commit = 'unknown';
try { commit = execSync('git rev-parse --short HEAD').toString().trim(); } catch { /* not a git checkout */ }
/** the developer menu and its pages (dev/*.html) are built too, but nothing links to them: they open by URL only.
 *  In the dev server /dev goes to the menu and /dev/cars, /dev/characters work without the extension. */
const devPages: Plugin = {
  name: 'heatwave-dev-pages',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const [path, query = ''] = (req.url ?? '').split('?');
      if (path === '/dev') {
        res.statusCode = 302;
        res.setHeader('Location', '/dev/' + (query ? '?' + query : ''));
        return res.end();
      }
      const m = /^\/dev\/([a-z]+)$/.exec(path);
      if (m) req.url = `/dev/${m[1]}.html${query ? '?' + query : ''}`;
      next();
    });
  },
};

export default defineConfig({
  plugins: [devPages],
  server: { port: 5173, open: false },
  define: { __COMMIT__: JSON.stringify(commit) },
  build: {
    target: 'es2022', chunkSizeWarningLimit: 2000,
    rollupOptions: { input: { main: 'index.html', dev: 'dev/index.html', devCars: 'dev/cars.html', devCharacters: 'dev/characters.html' } },
  },
});
