export type InstallationStatus = {
    completed: boolean;
    installedAt?: string | null;
    hasOwner: boolean;
    hasCashier: boolean;
    businessName?: string | null;
};

export type SystemRequirementCheck = {
    id: string;
    label: string;
    ok: boolean;
    detail: string;
};

export type SystemRequirementsStatus = {
    ok: boolean;
    platform: string;
    arch: string;
    appVersion: string;
    checks: SystemRequirementCheck[];
};

export type CompleteInstallationPayload = {
    businessName: string;
    branchName: string;
    ownerName: string;
    ownerPin: string;
    cashierName: string;
    cashierPin: string;
};
