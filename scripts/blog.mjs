import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const blogDir = path.join(root, 'blog');
const clientDist = path.join(blogDir, 'dist', 'client');
const serverEntry = path.join(blogDir, 'dist', 'server', 'entry.mjs');
const outDir = path.join(root, 'dist', 'blog');

if (!existsSync(path.join(blogDir, 'package.json'))) {
  throw new Error('Missing blog sub-repository at landing/blog');
}

execFileSync('npm', ['run', 'build'], {
  cwd: blogDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

if (!existsSync(clientDist) || !existsSync(serverEntry)) {
  throw new Error('Blog SSR build did not produce dist/client and dist/server/entry.mjs');
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
cpSync(clientDist, outDir, { recursive: true });
