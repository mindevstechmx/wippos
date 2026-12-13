import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function add100Shoes() {
    console.log('Agregando 100 productos de calzado...');

    const shoeBrands = ['Nike', 'Adidas', 'Puma', 'Reebok', 'Vans', 'Converse', 'Fila', 'Under Armour', 'New Balance', 'Asics', 'Skechers', 'Timberland'];
    const shoeTypes = ['Running', 'Casual', 'Bota', 'Entrenamiento', 'Skate', 'Tenis', 'Clásico', 'Deportivo', 'Senderismo', 'Urbano'];
    const colors = ['Negro', 'Blanco', 'Azul', 'Rojo', 'Gris', 'Verde', 'Amarillo', 'Naranja', 'Multicolor', 'Café'];

    let addedCount = 0;

    for (let i = 1; i <= 100; i++) {
        const brand = shoeBrands[Math.floor(Math.random() * shoeBrands.length)];
        const type = shoeTypes[Math.floor(Math.random() * shoeTypes.length)];
        const color = colors[Math.floor(Math.random() * colors.length)];
        const size = (Math.floor(Math.random() * 10) * 0.5) + 24; // Sizes 24.0 to 28.5

        await prisma.product.create({
            data: {
                sku: `ZAP-TEST-${Math.floor(Math.random() * 900000) + 100000}`, // Random SKU to prevent collisions
                name: `Zapato ${brand} ${type} ${color} T-${size.toFixed(1)}`,
                purchasePrice: Math.floor(Math.random() * 500) + 300,
                salePrice: Math.floor(Math.random() * 800) + 900,
                stock: Math.floor(Math.random() * 50) + 5, // Good stock
                decimalQuantity: false,
                isActive: true,
            }
        });
        addedCount++;
    }

    console.log(`Se agregaron ${addedCount} productos de calzado exitosamente.`);
}

add100Shoes()
    .catch(e => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
