export type UserRole = 'OWNER' | 'CASHIER';

export type SessionUser = {
    id: string;
    name: string;
    role: UserRole;
    active?: boolean;
    createdAt?: string;
    permissions?: {
        canDiscount: boolean;
        canChangePrice: boolean;
        canReturn: boolean;
        canVoidSale: boolean;
        canCashInOut: boolean;
        canViewHistory: boolean;
    };
};
