import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createReportStore } from './reportStore.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const staticDir = path.join(rootDir, 'admin-web');
const dataDir = process.env.ADMIN_DATA_DIR || path.join(rootDir, 'admin-data');
const port = Number(process.env.ADMIN_PORT || 8787);
const host = process.env.ADMIN_HOST || '127.0.0.1';

const adminEmail = process.env.ADMIN_EMAIL || '';
const adminPassword = process.env.ADMIN_PASSWORD || '';
const reportsApiKey = process.env.REPORTS_API_KEY || '';
const authSecret = process.env.ADMIN_AUTH_SECRET || '';
const isProduction = process.env.NODE_ENV === 'production';

const assertProductionSecrets = () => {
    if (!isProduction) {
        return;
    }

    const issues = [];
    if (!adminEmail) issues.push('ADMIN_EMAIL');
    if (!adminPassword) issues.push('ADMIN_PASSWORD');
    if (!reportsApiKey) issues.push('REPORTS_API_KEY');
    if (!authSecret) issues.push('ADMIN_AUTH_SECRET');

    if (issues.length) {
        throw new Error(`Configura las variables de entorno antes de producción: ${issues.join(', ')}`);
    }
};

const generateReportsApiKey = () => `wippos_${crypto.randomBytes(18).toString('base64url')}`;

const jsonHeaders = {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization',
};

const scryptHash = (password, salt = crypto.randomBytes(16).toString('hex')) => {
    const digest = crypto.scryptSync(password, salt, 32).toString('hex');
    return `${salt}:${digest}`;
};

const verifyPassword = (password, stored) => {
    const [salt, digest] = String(stored || '').split(':');
    if (!salt || !digest) return false;
    const computed = crypto.scryptSync(password, salt, 32).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(computed, 'hex'), Buffer.from(digest, 'hex'));
};

const base64url = (value) => Buffer.from(value).toString('base64url');

const createToken = (payload) => {
    const body = base64url(JSON.stringify(payload));
    const signature = crypto.createHmac('sha256', authSecret).update(body).digest('base64url');
    return `${body}.${signature}`;
};

const verifyToken = (token) => {
    const [body, signature] = String(token || '').split('.');
    if (!body || !signature) return null;
    const expected = crypto.createHmac('sha256', authSecret).update(body).digest('base64url');
    if (signature !== expected) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8'));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
};

const store = createReportStore({
    dataDir,
    adminEmail,
    adminPasswordHash: scryptHash(adminPassword),
    defaultReportsApiKey: reportsApiKey,
});

const sendJson = (res, status, payload) => {
    res.writeHead(status, jsonHeaders);
    res.end(JSON.stringify(payload));
};

const sendFile = (res, filePath, contentType) => {
    if (!existsSync(filePath)) {
        sendJson(res, 404, { error: 'No encontrado' });
        return;
    }
    res.writeHead(200, {
        'content-type': contentType,
        'access-control-allow-origin': '*',
    });
    res.end(readFileSync(filePath));
};

const readRequestBody = (req) => new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 2_000_000) {
            reject(new Error('Payload demasiado grande.'));
            req.destroy();
        }
    });
    req.on('end', () => {
        if (!body) {
            resolve({});
            return;
        }
        try {
            resolve(JSON.parse(body));
        } catch {
            reject(new Error('JSON inválido.'));
        }
    });
    req.on('error', reject);
});

const getAuthToken = (req) => {
    const header = req.headers.authorization || '';
    return header.startsWith('Bearer ') ? header.slice(7) : null;
};

const getBaseUrl = (req) => {
    const forwardedProto = req.headers['x-forwarded-proto'];
    const proto = typeof forwardedProto === 'string' && forwardedProto.trim()
        ? forwardedProto.split(',')[0].trim()
        : 'http';
    const hostHeader = req.headers.host || `${host}:${port}`;
    return `${proto}://${hostHeader}`;
};

const requireAdmin = (req, res) => {
    const token = getAuthToken(req);
    const payload = verifyToken(token);
    if (!payload) {
        sendJson(res, 401, { error: 'No autorizado' });
        return null;
    }
    return payload;
};

const requireReportsKey = (req, res) => {
    const token = getAuthToken(req);
    if (!token || token !== store.getReportsApiKey()) {
        sendJson(res, 401, { error: 'API key de reportes inválida' });
        return false;
    }
    return true;
};

const buildDashboardSummary = (reports) => {
    return reports.reduce((acc, report) => {
        acc.reportsCount += 1;
        acc.grossSales += Number(report.summary?.grossSales || 0);
        acc.netSales += Number(report.summary?.netSales || 0);
        acc.totalReturned += Number(report.summary?.totalReturned || 0);
        acc.salesCount += Number(report.summary?.salesCount || 0);
        return acc;
    }, {
        reportsCount: 0,
        grossSales: 0,
        netSales: 0,
        totalReturned: 0,
        salesCount: 0,
    });
};

const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'OPTIONS') {
        res.writeHead(204, jsonHeaders);
        res.end();
        return;
    }

    if (req.method === 'POST' && url.pathname === '/api/auth/login') {
        try {
            const body = await readRequestBody(req);
            const user = store.findUserByEmail(String(body.email || '').trim());
            if (!user || !verifyPassword(String(body.password || ''), user.passwordHash)) {
                sendJson(res, 401, { error: 'Credenciales inválidas' });
                return;
            }
            const token = createToken({
                sub: user.id,
                email: user.email,
                role: user.role,
                exp: Date.now() + (1000 * 60 * 60 * 12),
            });
            sendJson(res, 200, {
                token,
                user: {
                    id: user.id,
                    email: user.email,
                    name: user.name,
                    role: user.role,
                },
            });
        } catch (error) {
            sendJson(res, 400, { error: error.message });
        }
        return;
    }

    if (req.method === 'GET' && url.pathname === '/api/auth/me') {
        const auth = requireAdmin(req, res);
        if (!auth) return;
        sendJson(res, 200, { user: auth });
        return;
    }

    if (req.method === 'GET' && url.pathname === '/api/health') {
        sendJson(res, 200, {
            ok: true,
            service: 'panel-web-wippos',
            timestamp: new Date().toISOString(),
        });
        return;
    }

    if (req.method === 'POST' && url.pathname === '/api/reports/daily') {
        if (!requireReportsKey(req, res)) return;
        try {
            const body = await readRequestBody(req);
            const branchId = body?.business?.branchId;
            const dateFrom = body?.range?.dateFrom;
            const dateTo = body?.range?.dateTo;
            if (!branchId || !dateFrom || !dateTo) {
                sendJson(res, 400, { error: 'branchId, dateFrom y dateTo son obligatorios.' });
                return;
            }

            const reportId = crypto.createHash('sha1').update(`${branchId}:${dateFrom}:${dateTo}`).digest('hex');
            const nextReport = {
                id: reportId,
                branchId,
                businessName: body?.business?.name || 'WipPos',
                dateFrom,
                dateTo,
                payload: body,
                receivedAt: new Date().toISOString(),
            };
            store.upsertReport(nextReport);
            sendJson(res, 200, { success: true, reportId });
        } catch (error) {
            sendJson(res, 400, { error: error.message });
        }
        return;
    }

    if (req.method === 'GET' && url.pathname === '/api/reports/daily') {
        const auth = requireAdmin(req, res);
        if (!auth) return;

        const branchId = url.searchParams.get('branchId');
        const dateFrom = url.searchParams.get('dateFrom');
        const dateTo = url.searchParams.get('dateTo');

        const reports = store.listReports({ branchId, dateFrom, dateTo });

        sendJson(res, 200, {
            summary: buildDashboardSummary(reports.map((row) => row.payload)),
            reports: reports.map((row) => ({
                id: row.id,
                branchId: row.branchId,
                businessName: row.businessName,
                dateFrom: row.dateFrom,
                dateTo: row.dateTo,
                receivedAt: row.receivedAt,
                summary: row.payload.summary,
                breakdown: row.payload.breakdown,
            })),
        });
        return;
    }

    if (req.method === 'GET' && url.pathname === '/api/config') {
        const auth = requireAdmin(req, res);
        if (!auth) return;
        const baseUrl = getBaseUrl(req);
        sendJson(res, 200, {
            reportsEndpoint: `${baseUrl}/api/reports/daily`,
            defaultAdmin: adminEmail,
            reportsApiKey: store.getReportsApiKey(),
            suggestedBranchId: 'main-branch',
        });
        return;
    }

    if (req.method === 'POST' && url.pathname === '/api/config/reports-key/regenerate') {
        const auth = requireAdmin(req, res);
        if (!auth) return;
        const nextKey = store.setReportsApiKey(generateReportsApiKey());
        sendJson(res, 200, {
            reportsApiKey: nextKey,
        });
        return;
    }

    if (req.method === 'POST' && url.pathname === '/api/reports/reset') {
        const auth = requireAdmin(req, res);
        if (!auth) return;
        store.deleteAllReports();
        sendJson(res, 200, { success: true });
        return;
    }

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        sendFile(res, path.join(staticDir, 'index.html'), 'text/html; charset=utf-8');
        return;
    }

    if (req.method === 'GET' && url.pathname === '/app.js') {
        sendFile(res, path.join(staticDir, 'app.js'), 'application/javascript; charset=utf-8');
        return;
    }

    if (req.method === 'GET' && url.pathname === '/styles.css') {
        sendFile(res, path.join(staticDir, 'styles.css'), 'text/css; charset=utf-8');
        return;
    }

    sendJson(res, 404, { error: 'No encontrado' });
});

assertProductionSecrets();

server.listen(port, host, () => {
    console.log(`Panel web de WipPos ejecutándose en http://${host}:${port}`);
    console.log(`Acceso administrador inicial: ${adminEmail}`);
});
