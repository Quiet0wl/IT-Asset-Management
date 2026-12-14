import { fileURLToPath, URL } from 'node:url';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  if (mode === 'production') {
    for (const key of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY']) {
      if (!env[key]) throw new Error(`${key} is not set. Copy .env.example to .env or add it to the Netlify environment.`);
    }
  }
  return {
    plugins: [react()],
    optimizeDeps: { exclude: ['harfbuzzjs'] },
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    build: {
      outDir: 'dist',
      sourcemap: false,
      rolldownOptions: {
        output: {
          advancedChunks: {
            groups: [
              { name: 'react', test: /node_modules[\/](react|react-dom|react-router|scheduler|@tanstack)[\/]/ },
              { name: 'supabase', test: /node_modules[\/]@supabase[\/]/ },
            ],
          },
        },
      },
    },
    test: {
      include: ['src/**/*.test.ts', 'prototype/**/*.test.ts'],
      environment: 'node',
    },
  };
});
