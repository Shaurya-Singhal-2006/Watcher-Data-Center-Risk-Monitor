import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3001'
    }
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/chart.js') || id.includes('node_modules/@kurkle')) return 'charts';
          if (id.includes('node_modules/react')) return 'react-vendor';
        }
      }
    }
  }
});
