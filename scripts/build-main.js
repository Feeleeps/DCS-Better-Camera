const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const outDir = path.resolve(__dirname, '..', 'dist-main');
fs.rmSync(outDir, { recursive: true, force: true });

async function build() {
  await esbuild.build({
    entryPoints: {
      'main/index': path.resolve(__dirname, '..', 'src/main/index.ts'),
      'main/preload': path.resolve(__dirname, '..', 'src/main/preload.ts'),
      'main/input/win32Worker': path.resolve(
        __dirname,
        '..',
        'src/main/input/win32Worker.ts'
      ),
    },
    outdir: outDir,
    bundle: true,
    minify: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    external: ['electron', 'koffi'],
    logLevel: 'info',
  });
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
