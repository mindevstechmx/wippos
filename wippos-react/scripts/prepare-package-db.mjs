import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const sourceDbPath = path.join(projectRoot, 'prisma', 'dev.db');
const packageDbDir = path.join(projectRoot, 'build', 'package-db');
const packageDbPath = path.join(packageDbDir, 'dev.db');
const fallbackSourceDbPath = path.join(packageDbDir, 'dev.db');

const toPrismaSqliteUrl = (targetPath) => `file:${targetPath.replace(/\\/g, '/')}`;
const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');

await fs.mkdir(packageDbDir, { recursive: true });
const sourcePath = await fs.access(sourceDbPath).then(() => sourceDbPath).catch(() => null);
const fallbackPath = await fs.access(fallbackSourceDbPath).then(() => fallbackSourceDbPath).catch(() => null);

if (!sourcePath && !fallbackPath) {
    console.log('No se encontró base fuente. Creando una nueva desde cero...');
    execSync(`npx prisma migrate deploy`, {
        cwd: projectRoot,
        env: { ...process.env, DATABASE_URL: toPrismaSqliteUrl(packageDbPath) },
        stdio: 'inherit',
    });
    console.log('Base de empaquetado creada.');
} else {
    if (sourcePath && path.resolve(sourcePath) === path.resolve(packageDbPath)) {
        // No-op: sourceDbPath and packageDbPath point to the same file
    } else {
        await fs.copyFile(sourcePath || fallbackPath, packageDbPath);
    }

    console.log('Aplicando migraciones a la base de empaquetado...');
    execSync(`npx prisma migrate deploy`, {
        cwd: projectRoot,
        env: { ...process.env, DATABASE_URL: toPrismaSqliteUrl(packageDbPath) },
        stdio: 'inherit',
    });
}

const prisma = new PrismaClient({
    datasources: {
        db: {
            url: toPrismaSqliteUrl(packageDbPath),
        },
    },
});

try {
    await prisma.$transaction(async (tx) => {
        await tx.saleReturnItem.deleteMany();
        await tx.saleReturn.deleteMany();
        await tx.voidSale.deleteMany();
        await tx.saleItem.deleteMany();
        await tx.sale.deleteMany();
        await tx.cashMovement.deleteMany();
        await tx.auditEvent.deleteMany();
        await tx.inventoryMovement.deleteMany();
        await tx.shift.deleteMany();
        await tx.creditPayment.deleteMany();
        await tx.credit.deleteMany();
        await tx.customer.deleteMany();
        await tx.expense.deleteMany();
        await tx.product.deleteMany();
        await tx.category.deleteMany();
        await tx.user.deleteMany();

        const currentConfig = await tx.config.findUnique({ where: { branchId: 'main-branch' } });

        if (currentConfig) {
            await tx.config.update({
                where: { branchId: 'main-branch' },
                data: {
                    apiKey: 'mock-api-key',
                    installationCompleted: false,
                    installedAt: null,
                    ticketHeader: 'Gracias por su compra',
                    ticketFooter: 'WipPos',
                    currencySymbol: '$',
                    decimalLocale: 'es-MX',
                    businessName: 'WipPos',
                    businessPhone: null,
                    businessAddress: null,
                    businessRfc: null,
                },
            });
        } else {
            await tx.config.create({
                data: {
                    branchId: 'main-branch',
                    apiKey: 'mock-api-key',
                    installationCompleted: false,
                    ticketHeader: 'Gracias por su compra',
                    ticketFooter: 'WipPos',
                    themeColors: '{}',
                    currencySymbol: '$',
                    decimalLocale: 'es-MX',
                    businessName: 'WipPos',
                },
            });
        }
    });
} finally {
    await prisma.$disconnect();
}
