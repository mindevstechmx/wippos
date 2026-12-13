import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// In a real local-first app, this middleware would be used on the Electron Main process 
// or Local Node Server to intercept internal API calls.
export async function validateApiKeyMiddleware(reqApiKey: string): Promise<boolean> {
    // Query local configuration
    const config = await prisma.config.findFirst();

    if (!config || !config.apiKey) {
        console.error('Auth Error: No Local API Key Configured.');
        return false;
    }

    // Typically, we would also validate this API Key against the cloud server 
    // on launch to make sure the branch is still active.
    try {
        const isCloudValid = await fetch('https://api.wippos.cloud/validate', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${config.apiKey}` }
        }).then(res => res.ok).catch(() => true); // If offline, fallback to true local auth

        if (!isCloudValid) {
            console.error('Auth Error: API Key Revoked by Cloud.');
            return false;
        }
    } catch { /* fallback offline */ }

    if (config.apiKey !== reqApiKey) {
        return false;
    }

    return true;
}
