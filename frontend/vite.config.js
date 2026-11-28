import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '../backend');
const rootDir = path.resolve(__dirname, '..');

function resolveBackendPort(mode) {
  const rootEnv = loadEnv(mode, rootDir, '');
  const backendEnv = loadEnv(mode, backendDir, '');
  const rawPort = process.env.PORT || backendEnv.PORT || rootEnv.PORT || '5000';
  const parsed = Number.parseInt(rawPort, 10);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : 5000;
}

export default defineConfig(({ mode }) => {
  const backendPort = resolveBackendPort(mode);

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${backendPort}`,
          changeOrigin: true
        }
      }
    }
  };
});
