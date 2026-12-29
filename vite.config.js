import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4179',
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: [
        'index.html',
        'cart/index.html',
        'checkout/index.html',
        'contact/index.html',
        'delivery/index.html',
        'admin/index.html',
        'catalog/index.html',
        'new-arrivals/index.html',
        'top-selling/index.html',
        'sale/index.html',
        'catalog/casual/index.html',
        'catalog/formal/index.html',
        'catalog/party/index.html',
        'catalog/gym/index.html',
      ],
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
