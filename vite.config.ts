import { defineConfig } from 'vite';
export default defineConfig({
  build: { target: 'es2022', sourcemap: true },
  server: {
    proxy: {
      // Same path the Netlify function serves, so the browser code is identical in dev and production.
      '/api/ioda': {
        target: 'https://api.ioda.inetintel.cc.gatech.edu',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/ioda/, ''),
      },
    },
  },
});
