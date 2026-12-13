# Build stage
FROM node:20-bullseye-slim AS builder

WORKDIR /app

# Install native dependencies for sqlite/prisma and electron build (if linux target)
RUN apt-get update && apt-get install -y openssl python3 make g++ && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
COPY tsconfig*.json ./
COPY vite.config.ts ./
COPY prisma ./prisma/

RUN npm install
RUN npx prisma generate

COPY . .

# Build Vite frontend + Electron main scripts
RUN npm run build

# Production-like container for the Web App / Backend portion
FROM node:20-bullseye-slim

WORKDIR /app
RUN apt-get update && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-electron ./dist-electron
COPY --from=builder /app/prisma ./prisma

EXPOSE 5173 3000

# Entry script ensures DB exists and runs dev server (or production server)
CMD ["sh", "-c", "npx prisma db push && npm run dev"]
