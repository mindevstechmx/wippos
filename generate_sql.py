import random
import uuid

brands = ['Nike', 'Adidas', 'Puma', 'Reebok', 'Vans', 'Converse', 'Fila', 'Under Armour', 'New Balance', 'Asics', 'Skechers', 'Timberland']
types = ['Running', 'Casual', 'Bota', 'Entrenamiento', 'Skate', 'Tenis', 'Clásico', 'Deportivo', 'Senderismo', 'Urbano']
colors = ['Negro', 'Blanco', 'Azul', 'Rojo', 'Gris', 'Verde', 'Amarillo', 'Naranja', 'Multicolor', 'Café']

with open("insert_shoes.sql", "w") as f:
    f.write("BEGIN TRANSACTION;\n")
    for _ in range(100):
        brand = random.choice(brands)
        type_ = random.choice(types)
        color = random.choice(colors)
        size = (random.randint(0, 9) * 0.5) + 24

        id = str(uuid.uuid4())
        sku = f"ZAP-TEST-{random.randint(100000, 999999)}"
        name = f"Zapato {brand} {type_} {color} T-{size:.1f}"
        purchasePrice = random.randint(300, 800)
        salePrice = purchasePrice + random.randint(300, 800)
        stock = random.randint(5, 55)

        f.write(f"INSERT INTO Product (id, sku, name, purchasePrice, salePrice, stock, decimalQuantity, isActive) VALUES ('{id}', '{sku}', '{name}', {purchasePrice}, {salePrice}, {stock}, 0, 1);\n")
    
    f.write("COMMIT;\n")

print("SQL generated")
