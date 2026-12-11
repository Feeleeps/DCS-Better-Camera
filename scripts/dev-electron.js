const { spawn } = require('child_process');
const path = require('path');
const electronBinary = require('electron');

const child = spawn(electronBinary, ['.'], {
  cwd: path.resolve(__dirname, '..'),
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_DEV_SERVER_URL: 'http://127.0.0.1:5173',
  },
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
