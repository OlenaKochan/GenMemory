// npm run dev — starts the whole app for development with one command:
// PostgreSQL (Docker), the API (server/, :4000) and the frontend (client/, :5173).
// The AI service is started separately with `npm run ai` (it loads ~2.5 GB of models).
import { spawn, spawnSync } from 'node:child_process';

const db = spawnSync('docker', ['compose', 'up', '-d'], { stdio: 'inherit', shell: true });
if (db.status !== 0) console.warn('\n[dev] Could not start PostgreSQL in Docker. Is Docker Desktop running?\n');

const parts = [
  { name: 'api', dir: 'server', color: 36 },
  { name: 'web', dir: 'client', color: 35 },
];
const children = parts.map(({ name, dir, color }) => {
  const child = spawn('npm', ['run', 'dev'], { cwd: dir, shell: true });
  const prefix = `\x1b[${color}m[${name}]\x1b[0m `;
  const print = (stream) => (chunk) => {
    for (const line of chunk.toString().split(/\r?\n/)) if (line) stream.write(prefix + line + '\n');
  };
  child.stdout.on('data', print(process.stdout));
  child.stderr.on('data', print(process.stderr));
  child.on('exit', (code) => { console.log(`${prefix}stopped (${code ?? 'signal'})`); stopAll(code ?? 0); });
  return child;
});

console.log('\n[dev] Open http://localhost:5173  (API: http://localhost:4000)\n');

let stopping = false;
function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null) continue;
    // On Windows the npm process tree has to be killed as a whole.
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGTERM');
  }
  process.exit(code);
}
process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));