import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Keep the rendering OS, browser and fonts identical on workstations and CI.
const image = 'mcr.microsoft.com/playwright:v1.66.0-noble@sha256:34fd38488e4367bb217f88795119f8f07eb2822ee8684d7f24d3430945319bbe';
const root = fileURLToPath(new URL('../../', import.meta.url));
const update = process.argv.includes('--update');
const result = spawnSync('docker', [
  'run', '--rm', '--platform', 'linux/amd64', '--ipc=host',
  '--mount', `type=bind,source=${root},target=/workspace`,
  '--workdir', '/workspace/packages/ui', '--env', 'CI=1', image,
  'node', 'node_modules/@playwright/test/cli.js', 'test',
  ...(update ? ['--update-snapshots'] : []),
], { stdio: 'inherit' });
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
