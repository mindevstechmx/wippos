import { execSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.resolve(__dirname, '../../prisma/dev.db');
const backupPath = `${dbPath}.bak`;

export function checkAndBackup() {
    console.log('Running self-healing DB check...');
    if (!fs.existsSync(dbPath)) return;

    try {
        const checkStr = `sqlite3 "${dbPath}" "PRAGMA integrity_check;"`;
        const result = execSync(checkStr, { encoding: 'utf-8' });

        if (result.trim() === 'ok') {
            console.log('Integrity check passed. Taking backup...');
            fs.copyFileSync(dbPath, backupPath);
            console.log('Backup successful.');
        } else {
            console.warn('Integrity check failed! Restoring from backup if exists...');
            if (fs.existsSync(backupPath)) {
                fs.copyFileSync(backupPath, dbPath);
                console.log('Restored from backup.');
            }
        }
    } catch (error) {
        console.error('Failed executing sqlite3. Ensure sqlite3 is installed:', error);
    }
}

// Implement minimal cron for daily sync
setInterval(() => {
    const currentHour = new Date().getHours();
    // Run at 2 AM
    if (currentHour === 2) {
        checkAndBackup();
    }
}, 3600000); // Check every hour
