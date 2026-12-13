import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
    console.log('Seeding Database...');

    // Wipe old data
    await prisma.saleItem.deleteMany({});
    await prisma.sale.deleteMany({});
    await prisma.inventoryMovement.deleteMany({});
    await prisma.creditPayment.deleteMany({});
    await prisma.credit.deleteMany({});
    await prisma.customer.deleteMany({});
    await prisma.expense.deleteMany({});
    await prisma.product.deleteMany({});
    await prisma.user.deleteMany({});

    // Create Users
    const admin = await prisma.user.create({
        data: {
            name: 'Admin Zapatería',
            username: 'admin',
            password: 'pbkdf2_hashed_password', // Mocked hash
            role: 'SuperAdmin',
        }
    });

    // Create 50 shoe products
    const shoeBrands = ['Nike', 'Adidas', 'Puma', 'Reebok', 'Vans', 'Converse', 'Fila', 'Under Armour', 'New Balance', 'Asics'];
    const shoeTypes = ['Running', 'Casual', 'Bota', 'Entrenamiento', 'Skate', 'Tenis', 'Clásico', 'Deportivo'];
    const colors = ['Negro', 'Blanco', 'Azul', 'Rojo', 'Gris'];

    for (let i = 1; i <= 50; i++) {
        const brand = shoeBrands[Math.floor(Math.random() * shoeBrands.length)];
        const type = shoeTypes[Math.floor(Math.random() * shoeTypes.length)];
        const color = colors[Math.floor(Math.random() * colors.length)];
        const size = (Math.floor(Math.random() * 10) * 0.5) + 24; // Sizes 24.0 to 28.5

        await prisma.product.create({
            data: {
                sku: `ZAP-${1000 + i}`,
                name: `Tenis ${brand} ${type} ${color} T-${size.toFixed(1)}`,
                purchasePrice: Math.floor(Math.random() * 500) + 300,
                salePrice: Math.floor(Math.random() * 800) + 900,
                stock: Math.floor(Math.random() * 20) + 2,
                decimalQuantity: false,
                isActive: true,
            }
        });
    }

    // Create 5 bulk/decimal products (e.g. materials sold by meter or weight)
    for (let i = 1; i <= 5; i++) {
        await prisma.product.create({
            data: {
                sku: `MAT-${2000 + i}`,
                name: i === 1 ? 'Agujetas Tubulares (Metro)' : i === 2 ? 'Cinta Velcro (Metro)' : i === 3 ? 'Rollo de Gamuza (Metro)' : `Material a Granel ${i}`,
                purchasePrice: Math.floor(Math.random() * 10) + 5,
                salePrice: Math.floor(Math.random() * 20) + 15,
                stock: Math.floor(Math.random() * 50) + 5,
                decimalQuantity: true,
                isActive: true,
            }
        });
    }

    // Create 3 active debt clients with history
    for (let i = 1; i <= 3; i++) {
        const customer = await prisma.customer.create({
            data: {
                name: `Customer ${i} with Debt`,
            }
        });

        await prisma.credit.create({
            data: {
                customerId: customer.id,
                pendingBalance: Math.floor(Math.random() * 500) + 100,
                creditLimit: 1000,
                payments: {
                    create: [
                        { amount: 50 },
                        { amount: 25 }
                    ]
                }
            }
        });
    }

    // Generate 7 days sales history
    const products = await prisma.product.findMany({ take: 5 });
    for (let d = 0; d < 7; d++) {
        const date = new Date();
        date.setDate(date.getDate() - d);

        await prisma.sale.create({
            data: {
                folio: Math.floor(Math.random() * 1000000) + 1,
                userId: admin.id,
                timestamp: date,
                subtotal: 100,
                taxes: 16,
                total: 116,
                paymentMethod: 'CASH',
                syncStatus: 'SYNCED',
                items: {
                    create: products.map((p: any) => ({
                        product: { connect: { id: p.id } },
                        quantity: 1,
                        price: p.salePrice,
                        purchasePrice: p.purchasePrice,
                        total: p.salePrice
                    }))
                }
            }
        });
    }

    // Create Config
    await prisma.config.upsert({
        where: { branchId: 'main-branch' },
        create: {
            branchId: 'main-branch',
            apiKey: 'mock-api-key',
            ticketHeader: '¡Gracias por su compra!',
            ticketFooter: 'WipPos Demo',
            themeColors: '{}',
            currencySymbol: '$',
            decimalLocale: 'es-MX'
        },
        update: {}
    });

    // Create Expenses for last 7 days
    for (let d = 0; d < 7; d++) {
        const date = new Date();
        date.setDate(date.getDate() - d);
        await prisma.expense.create({
            data: {
                concept: `Gasto Operativo Día ${d}`,
                amount: Math.floor(Math.random() * 200) + 50,
                categoryId: 'operacion',
                date: date
            }
        });
    }

    console.log('Seed completed.');
}

main()
    .catch(e => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
