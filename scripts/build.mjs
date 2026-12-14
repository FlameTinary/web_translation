import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

const root = process.cwd();
const distDir = path.resolve(root, 'dist');
const isWatch = process.argv.includes('--watch');

async function buildExtension() {
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });

  // 1. Build popup.html & options.html + copy public/ (manifest.json, icons)
  await build({
    root,
    configFile: false,
    plugins: [react()],
    publicDir: 'public',
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      sourcemap: false,
      rollupOptions: {
        input: {
          popup: path.resolve(root, 'popup.html'),
          options: path.resolve(root, 'options.html'),
        },
      },
      watch: isWatch ? {} : null,
    },
  });

  // 2. Build MV3 Background Service Worker as self-contained ES module
  await build({
    root,
    configFile: false,
    publicDir: false,
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      sourcemap: false,
      lib: {
        entry: path.resolve(root, 'src/background/index.ts'),
        formats: ['es'],
        fileName: () => 'background.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
      watch: isWatch ? {} : null,
    },
  });

  // 3. Build Content Script as standalone IIFE (no ES imports)
  await build({
    root,
    configFile: false,
    publicDir: false,
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      sourcemap: false,
      cssCodeSplit: false,
      lib: {
        entry: path.resolve(root, 'src/content/index.ts'),
        name: 'AIWebTranslatorContent',
        formats: ['iife'],
        fileName: () => 'content.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
      watch: isWatch ? {} : null,
    },
  });

  // Verify content.js has no top-level ES import statements
  const contentJsPath = path.join(distDir, 'content.js');
  if (fs.existsSync(contentJsPath)) {
    const contentJs = fs.readFileSync(contentJsPath, 'utf8');
    if (/^\s*import\s+/m.test(contentJs)) {
      throw new Error('Build error: dist/content.js contains ES import statements!');
    }
  }

  console.log('Extension build complete -> dist/');
}

buildExtension().catch((err) => {
  console.error(err);
  process.exit(1);
});
