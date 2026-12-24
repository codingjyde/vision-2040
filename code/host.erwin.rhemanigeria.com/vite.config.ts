import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Development proxy: the server (PORT_WEB=20400) owns auth, API and
// health. Same-origin proxying keeps credentials and the erwin-csrf
// double-submit cookie working without CORS handling. /login is NOT
// proxied: the SPA history fallback serves the host SignIn route.
const proxyPaths = ['/api', '/auth', '/health'];

export default defineConfig({
  plugins: [react()],
  server: {
    port: 20403,
    proxy: Object.fromEntries(
      proxyPaths.map((path) => [path, { target: 'http://127.0.0.1:20400', changeOrigin: false }]),
    ),
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
});
