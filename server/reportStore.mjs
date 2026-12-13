import Database from 'better-sqlite3';
import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';

export const createReportStore = ({ dataDir, adminEmail, adminPasswordHash, defaultReportsApiKey }) => {
    if (!existsSync(dataDir)) {
        mkdirSync(dataDir, { recursive: true });
    }

    const dbFile = path.join(dataDir, 'reports-store.sqlite');
    const legacyJsonFile = path.join(dataDir, 'reports-store.json');
    const db = new Database(dbFile);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    db.exec(`
        CREATE TABLE IF NOT EXISTS config (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            role TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS reports (
            id TEXT PRIMARY KEY,
            branch_id TEXT NOT NULL,
            business_name TEXT NOT NULL,
            date_from TEXT NOT NULL,
            date_to TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            received_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_reports_branch_date ON reports(branch_id, date_from, date_to);
        CREATE INDEX IF NOT EXISTS idx_reports_received_at ON reports(received_at);
    `);

    const getConfigValue = db.prepare('SELECT value FROM config WHERE key = ?');
    const setConfigValue = db.prepare(`
        INSERT INTO config(key, value)
        VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `);

    const ensureSeedData = () => {
        const reportsApiKey = getConfigValue.get('reportsApiKey')?.value;
        if (!reportsApiKey) {
            setConfigValue.run('reportsApiKey', defaultReportsApiKey);
        }

        db.prepare(`
            INSERT INTO users(id, email, name, role, password_hash, created_at)
            VALUES (@id, @email, @name, @role, @password_hash, @created_at)
            ON CONFLICT(id) DO UPDATE SET
                email = excluded.email,
                name = excluded.name,
                role = excluded.role,
                password_hash = excluded.password_hash
        `).run({
            id: 'admin-1',
            email: adminEmail,
            name: 'Itza',
            role: 'SUPERADMIN',
            password_hash: adminPasswordHash,
            created_at: new Date().toISOString(),
        });
    };

    const migrateLegacyJson = () => {
        if (!existsSync(legacyJsonFile)) {
            return;
        }

        const reportCount = db.prepare('SELECT COUNT(*) AS count FROM reports').get().count;
        if (reportCount > 0) {
            return;
        }

        try {
            const legacy = JSON.parse(readFileSync(legacyJsonFile, 'utf8'));
            if (legacy?.config?.reportsApiKey) {
                setConfigValue.run('reportsApiKey', legacy.config.reportsApiKey);
            }
            if (Array.isArray(legacy?.users)) {
                const stmt = db.prepare(`
                    INSERT OR REPLACE INTO users(id, email, name, role, password_hash, created_at)
                    VALUES (@id, @email, @name, @role, @password_hash, @created_at)
                `);
                for (const user of legacy.users) {
                    stmt.run({
                        id: user.id,
                        email: user.email,
                        name: user.name,
                        role: user.role,
                        password_hash: user.passwordHash,
                        created_at: user.createdAt,
                    });
                }
            }
            if (Array.isArray(legacy?.reports)) {
                const stmt = db.prepare(`
                    INSERT OR REPLACE INTO reports(id, branch_id, business_name, date_from, date_to, payload_json, received_at)
                    VALUES (@id, @branch_id, @business_name, @date_from, @date_to, @payload_json, @received_at)
                `);
                for (const report of legacy.reports) {
                    stmt.run({
                        id: report.id,
                        branch_id: report.branchId,
                        business_name: report.businessName || 'WipPos',
                        date_from: report.dateFrom,
                        date_to: report.dateTo,
                        payload_json: JSON.stringify(report.payload || {}),
                        received_at: report.receivedAt || new Date().toISOString(),
                    });
                }
            }
            unlinkSync(legacyJsonFile);
        } catch {
            // preserve legacy file if migration fails
        }
    };

    migrateLegacyJson();
    ensureSeedData();

    return {
        getReportsApiKey() {
            return getConfigValue.get('reportsApiKey')?.value || defaultReportsApiKey;
        },
        setReportsApiKey(nextValue) {
            setConfigValue.run('reportsApiKey', nextValue);
            return nextValue;
        },
        findUserByEmail(email) {
            const row = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?) LIMIT 1').get(email);
            return row
                ? {
                    id: row.id,
                    email: row.email,
                    name: row.name,
                    role: row.role,
                    passwordHash: row.password_hash,
                    createdAt: row.created_at,
                }
                : null;
        },
        upsertReport(report) {
            db.prepare(`
                INSERT INTO reports(id, branch_id, business_name, date_from, date_to, payload_json, received_at)
                VALUES (@id, @branch_id, @business_name, @date_from, @date_to, @payload_json, @received_at)
                ON CONFLICT(id) DO UPDATE SET
                    branch_id = excluded.branch_id,
                    business_name = excluded.business_name,
                    date_from = excluded.date_from,
                    date_to = excluded.date_to,
                    payload_json = excluded.payload_json,
                    received_at = excluded.received_at
            `).run({
                id: report.id,
                branch_id: report.branchId,
                business_name: report.businessName,
                date_from: report.dateFrom,
                date_to: report.dateTo,
                payload_json: JSON.stringify(report.payload || {}),
                received_at: report.receivedAt,
            });
        },
        listReports(filters = {}) {
            let sql = 'SELECT * FROM reports WHERE 1 = 1';
            const params = [];
            if (filters.branchId) {
                sql += ' AND branch_id = ?';
                params.push(filters.branchId);
            }
            if (filters.dateFrom) {
                sql += ' AND substr(date_from, 1, 10) >= ?';
                params.push(filters.dateFrom);
            }
            if (filters.dateTo) {
                sql += ' AND substr(date_to, 1, 10) <= ?';
                params.push(filters.dateTo);
            }
            sql += ' ORDER BY date_from DESC';

            return db.prepare(sql).all(...params).map((row) => ({
                id: row.id,
                branchId: row.branch_id,
                businessName: row.business_name,
                dateFrom: row.date_from,
                dateTo: row.date_to,
                payload: JSON.parse(row.payload_json),
                receivedAt: row.received_at,
            }));
        },
        deleteAllReports() {
            db.prepare('DELETE FROM reports').run();
        },
    };
};
