#!/bin/bash
# Este script levanta únicamente el frontend (Panel Web)
# Ideal para diseño, maquetado de UI o acceder desde otro dispositivo en red local.
# Nota: La base de datos SQLite no funciona nativamente en este modo.

echo "================================================="
echo "💻 Iniciando WipPos en modo NAVEGADOR WEB..."
echo "================================================="
HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-5173}"
echo "La interfaz estará disponible en: http://$HOST:$PORT"
echo "Presiona Ctrl+C para detener."
echo ""

npx vite --host "$HOST" --port "$PORT" --strictPort
