#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT=5173

echo "================================================="
echo "Reiniciando WipPos (Electron)"
echo "Proyecto: $ROOT_DIR"
echo "================================================="

kill_project_processes() {
  local pattern="$1"
  local pids
  pids="$(pgrep -af "$pattern" 2>/dev/null | awk -v root="$ROOT_DIR" '$0 ~ root { print $1 }' || true)"

  if [[ -n "$pids" ]]; then
    echo "Cerrando procesos: $pattern"
    # shellcheck disable=SC2086
    kill -TERM $pids 2>/dev/null || true
  fi
}

kill_project_processes "vite"
kill_project_processes "electron"
kill_project_processes "concurrently"
kill_project_processes "wait-on"
kill_project_processes "npm run dev"

sleep 1

# Fuerza cierre si quedan procesos huérfanos del proyecto.
force_kill_project_processes() {
  local pattern="$1"
  local pids
  pids="$(pgrep -af "$pattern" 2>/dev/null | awk -v root="$ROOT_DIR" '$0 ~ root { print $1 }' || true)"
  if [[ -n "$pids" ]]; then
    echo "Forzando cierre: $pattern"
    # shellcheck disable=SC2086
    kill -KILL $pids 2>/dev/null || true
  fi
}

force_kill_project_processes "vite"
force_kill_project_processes "electron"
force_kill_project_processes "concurrently"
force_kill_project_processes "wait-on"
force_kill_project_processes "npm run dev"

# Si el puerto quedó ocupado por otro proceso, lo liberamos.
if command -v lsof >/dev/null 2>&1; then
  PORT_PIDS="$(lsof -ti :"$PORT" 2>/dev/null || true)"
  if [[ -n "$PORT_PIDS" ]]; then
    echo "Liberando puerto $PORT..."
    # shellcheck disable=SC2086
    kill -TERM $PORT_PIDS 2>/dev/null || true
    sleep 1
    PORT_PIDS="$(lsof -ti :"$PORT" 2>/dev/null || true)"
    if [[ -n "$PORT_PIDS" ]]; then
      # shellcheck disable=SC2086
      kill -KILL $PORT_PIDS 2>/dev/null || true
    fi
  fi
fi

sleep 1

echo "Levantando Electron..."
cd "$ROOT_DIR"

if npm run dev; then
  exit 0
fi

echo ""
echo "No se pudo iniciar con Vite (modo dev). Activando fallback local sin servidor..."
echo "Fallback: build de frontend + Electron con dist local."
exec npm run dev:electron-local
