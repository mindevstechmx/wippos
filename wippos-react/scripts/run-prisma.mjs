import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
if (!args.length) {
    console.error('Usage: node ./scripts/run-prisma.mjs <prisma-args...>');
    process.exit(1);
}

const env = {
    ...process.env,
    DATABASE_URL: process.env.DATABASE_URL || 'file:./prisma/dev.db',
};

const child = spawn('npx', ['prisma', ...args], {
    stdio: 'inherit',
    shell: true,
    env,
});

child.on('exit', (code) => {
    process.exit(code ?? 0);
});

child.on('error', (error) => {
    console.error(error);
    process.exit(1);
});
