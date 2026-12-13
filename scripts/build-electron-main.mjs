import { mkdir, cp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const distElectronDir = path.join(projectRoot, 'dist-electron');
const generatedPrismaDir = path.join(projectRoot, 'node_modules', '.prisma', 'client');

const run = (command, args) => new Promise((resolve, reject) => {
    const child = spawn(command, args, {
        cwd: projectRoot,
        stdio: 'inherit',
        shell: process.platform === 'win32',
    });

    child.on('exit', (code) => {
        if (code === 0) {
            resolve();
            return;
        }
        reject(new Error(`${command} exited with code ${code}`));
    });

    child.on('error', reject);
});

await rm(distElectronDir, { recursive: true, force: true });

await run('npm', [
    'exec',
    '--',
    'tsc',
    'electron/main.ts',
    '--outDir',
    'dist-electron',
    '--target',
    'es2022',
    '--module',
    'esnext',
    '--moduleResolution',
    'node',
    '--allowSyntheticDefaultImports',
    'true',
    '--esModuleInterop',
    'true',
    '--skipLibCheck',
    'true',
]);

await mkdir(distElectronDir, { recursive: true });
await cp(
    path.join(projectRoot, 'dist-electron', 'electron', 'main.js'),
    path.join(projectRoot, 'dist-electron', 'main.js'),
    { force: true }
);
await cp(
    path.join(projectRoot, 'electron', 'preload.cjs'),
    path.join(projectRoot, 'dist-electron', 'preload.cjs'),
    { force: true }
);
await cp(
    generatedPrismaDir,
    path.join(projectRoot, 'dist-electron', 'generated', 'prisma-client'),
    { recursive: true, force: true }
);
