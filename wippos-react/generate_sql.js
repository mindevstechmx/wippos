import fs from 'fs';
import { randomUUID } from 'crypto';

const shoeBrands = ['Nike', 'Adidas', 'Puma', 'Reebok', 'Vans', 'Converse', 'Fila', 'Under Armour', 'New Balance', 'Asics', 'Skechers', 'Timberland'];
const shoeTypes = ['Running', 'Casual', 'Bota', 'Entrenamiento', 'Skate', 'Tenis', 'Clásico', 'Deportivo', 'Senderismo', 'Urbano'];
const colors = ['Negro', 'Blanco', 'Azul', 'Rojo', 'Gris', 'Verde', 'Amarillo', 'Naranja', 'Multicolor', 'Café'];

let sql = `BEGIN TRANSACTION;\n`;

for (let i = 1; i <= 100; i++) {
    const brand = shoeBrands[Math.floor(Math.random() * shoeBrands.length)];
    const type = shoeTypes[Math.floor(Math.random() * shoeTypes.length)];
    const color = colors[Math.floor(Math.random() * colors.length)];
    const size = (Math.floor(Math.random() * 10) * 0.5) + 24;

    const id = randomUUID();
    const sku = `ZAP-TEST-${Math.floor(Math.random() * 900000) + 100000}`;
    const name = `Zapato ${brand} ${type} ${color} T-${size.toFixed(1)}`;
    const purchasePrice = Math.floor(Math.random() * 500) + 300;
    const salePrice = Math.floor(Math.random() * 800) + 900;
    const stock = Math.floor(Math.random() * 50) + 5;

    sql += `INSERT INTO Product (id, sku, name, purchasePrice, salePrice, stock, decimalQuantity, isActive) VALUES ('${id}', '${sku}', '${name}', ${purchasePrice}, ${salePrice}, ${stock}, 0, 1);\n`;
}

sql += `COMMIT;\n`;

fs.writeFileSync('insert_shoes.sql', sql);
console.log('SQL generado en insert_shoes.sql');
