import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const viteCli = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');

function isPortAvailable(port, host) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, host, () => probe.close(() => resolve(true)));
  });
}

for (const [label, port, host] of [
  ['Watcher API', Number(process.env.WATCHER_API_PORT || 3001), '127.0.0.1'],
  ['Sensor bridge', Number(process.env.SENSOR_BRIDGE_PORT || 3002), process.env.SENSOR_BRIDGE_HOST || '127.0.0.1']
]) {
  if (!await isPortAvailable(port, host)) {
    console.error(`${label} port ${port} is already in use.`);
    console.error('Another Watcher instance may already be running. Use that instance, or stop it with Ctrl+C in its terminal before running npm run dev again.');
    process.exit(1);
  }
}

const children = [
  spawn(process.execPath, [viteCli, '--host', '127.0.0.1'], { cwd: root, stdio: 'inherit' }),
  spawn(process.execPath, [path.join(root, 'server.cjs')], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, WATCHER_API_ONLY: 'true' }
  })
];

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  children.forEach((child) => {
    if (!child.killed) child.kill('SIGTERM');
  });
  setTimeout(() => process.exit(code), 250);
}

children.forEach((child) => {
  child.on('error', (error) => {
    console.error(`Could not start ${child.spawnargs.join(' ')}: ${error.message}`);
    shutdown(1);
  });
  child.on('exit', (code) => {
    if (!shuttingDown && code !== 0) shutdown(code || 1);
  });
});

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
