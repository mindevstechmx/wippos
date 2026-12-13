import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export class SyncEngine {
    private isProcessing = false;

    async checkConnection(): Promise<boolean> {
        try {
            // Dummy check to Google or Central API
            const res = await fetch('https://1.1.1.1', { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    }

    async processQueue() {
        if (this.isProcessing) return;
        this.isProcessing = true;

        try {
            const isOnline = await this.checkConnection();
            if (!isOnline) {
                console.log('SyncEngine: Offline, skipping sync.');
                this.isProcessing = false;
                return;
            }

            console.log('SyncEngine: Online, starting sync...');
            const pendingSales = await prisma.sale.findMany({
                where: { syncStatus: 'PENDING' },
                include: { items: true }
            });

            for (const sale of pendingSales) {
                console.log(`Syncing sale ${sale.folio}...`);
                // Simulate API call to cloud
                await new Promise(resolve => setTimeout(resolve, 500));

                await prisma.sale.update({
                    where: { id: sale.id },
                    data: { syncStatus: 'SYNCED' }
                });
            }

            console.log(`SyncEngine: Synced ${pendingSales.length} records.`);
        } catch (error) {
            console.error('SyncEngine Error:', error);
        } finally {
            this.isProcessing = false;
        }
    }

    startWorker() {
        // Run every 10 seconds without blocking main thread
        setInterval(() => {
            this.processQueue();
        }, 10000);
    }
}

export const syncEngine = new SyncEngine();
