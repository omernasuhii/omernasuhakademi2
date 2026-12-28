import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
        '$lib': path.resolve(__dirname, 'src/lib'),
      },
    },
    build: {
      sourcemap: 'hidden' as const,
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          manualChunks(id: string): string | undefined {
            const normalized = id.replace(/\\/g, '/');

            if (normalized.endsWith('/src/lib/config/i18n-fallbacks.ts')) {
              return 'app-i18n';
            }

            if (
              normalized.includes('/src/lib/config/blueprint/panels/') ||
              normalized.endsWith('/src/lib/config/legal-documents.ts') ||
              normalized.endsWith('/src/lib/config/public-showcase.ts')
            ) {
              return 'app-config-data';
            }

            if (!normalized.includes('/node_modules/')) {
              return undefined;
            }

            if (
              /\/node_modules\/(react|react-dom|scheduler)\//.test(normalized)
            ) {
              return 'vendor-react';
            }

            if (
              /\/node_modules\/(firebase\/(app|auth|functions)|@firebase\/(app|auth|functions|util|component|logger))\//.test(
                normalized
              )
            ) {
              return 'vendor-firebase-app';
            }

            if (
              /\/node_modules\/(firebase\/(firestore|storage)|@firebase\/(firestore|storage|webchannel-wrapper))\//.test(
                normalized
              )
            ) {
              return 'vendor-firebase-data';
            }

            if (/\/node_modules\/lucide-react\//.test(normalized)) {
              return 'vendor-icons';
            }

            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
