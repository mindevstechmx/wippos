import ExcelJS from 'exceljs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export async function importProductsFromExcel(filePath: string) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(filePath);

    const worksheet = workbook.worksheets[0];
    if (!worksheet) throw new Error('No worksheets found');

    const productsToUpsert: any[] = [];

    worksheet.eachRow((row, rowNumber) => {
        // Skip header row
        if (rowNumber === 1) return;

        const sku = row.getCell(1).text?.trim();
        const name = row.getCell(2).text?.trim();
        const purchasePrice = parseFloat(row.getCell(3).text) || 0;
        const salePrice = parseFloat(row.getCell(4).text) || 0;
        const stock = parseFloat(row.getCell(5).text) || 0;
        const decimalQuantity = row.getCell(6).value === true || row.getCell(6).text?.toLowerCase() === 'true';

        if (sku && name) {
            productsToUpsert.push({
                sku,
                name,
                purchasePrice,
                salePrice,
                stock,
                decimalQuantity,
            });
        }
    });

    let upsertedCount = 0;
    for (const product of productsToUpsert) {
        await prisma.product.upsert({
            where: { sku: product.sku },
            update: {
                name: product.name,
                purchasePrice: product.purchasePrice,
                salePrice: product.salePrice,
                stock: product.stock,
                decimalQuantity: product.decimalQuantity,
            },
            create: {
                sku: product.sku,
                name: product.name,
                purchasePrice: product.purchasePrice,
                salePrice: product.salePrice,
                stock: product.stock,
                decimalQuantity: product.decimalQuantity,
            },
        });
        upsertedCount++;
    }

    return { success: true, count: upsertedCount };
}
