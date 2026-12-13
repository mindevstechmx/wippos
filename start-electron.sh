#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT=5173
ADMIN_PORT="${ADMIN_PORT:-8787}"
ADMIN_PID=""
DEV_PID=""

echo "================================================="
echo "Iniciando WipPos en desarrollo"
echo "Proyecto: $ROOT_DIR"
echo "Admin web: http://127.0.0.1:$ADMIN_PORT"
echo "Desktop dev: http://127.0.0.1:$PORT"
echo "================================================="
echo "Preparando entorno local..."
echo ""

cd "$ROOT_DIR"

if [[ ! -d node_modules ]]; then
  echo "No existe node_modules. Ejecuta 'npm install' antes de iniciar."
  exit 1
fi

ensure_native_modules() {
  local current_version
  current_version=$(node -p "process.versions.modules" 2>/dev/null || echo "0")
  local cached_version=""
  local marker="$ROOT_DIR/node_modules/.node-module-version"

  if [[ -f "$marker" ]]; then
    cached_version=$(cat "$marker")
  fi

  if [[ "$current_version" != "$cached_version" ]]; then
    echo "Recompilando módulos nativos para Node.js v$(node -v) (NODE_MODULE_VERSION=$current_version)..."
    npm rebuild better-sqlite3 2>&1
    echo "$current_version" > "$marker"
    echo ""
  fi
}

kill_project_processes() {
  local pattern="$1"
  local pids
  pids="$(pgrep -af "$pattern" 2>/dev/null | awk -v root="$ROOT_DIR" '$0 ~ root { print $1 }' || true)"

  if [[ -n "$pids" ]]; then
    echo "Cerrando procesos previos: $pattern"
    # shellcheck disable=SC2086
    kill -TERM $pids 2>/dev/null || true
  fi
}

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

kill_project_processes "vite"
kill_project_processes "electron"
kill_project_processes "concurrently"
kill_project_processes "wait-on"
kill_project_processes "npm run dev"
kill_project_processes "npm run dev:electron-local"
kill_project_processes "server/admin-server.mjs"
kill_project_processes "npm run admin:server"

sleep 1

force_kill_project_processes "vite"
force_kill_project_processes "electron"
force_kill_project_processes "concurrently"
force_kill_project_processes "wait-on"
force_kill_project_processes "npm run dev"
force_kill_project_processes "npm run dev:electron-local"
force_kill_project_processes "server/admin-server.mjs"
force_kill_project_processes "npm run admin:server"

if command -v lsof >/dev/null 2>&1; then
  release_port() {
    local target_port="$1"
    local target_pids
    target_pids="$(lsof -ti :"$target_port" 2>/dev/null || true)"
    if [[ -n "$target_pids" ]]; then
      echo "Liberando puerto $target_port..."
      # shellcheck disable=SC2086
      kill -TERM $target_pids 2>/dev/null || true
      sleep 1
      target_pids="$(lsof -ti :"$target_port" 2>/dev/null || true)"
      if [[ -n "$target_pids" ]]; then
        # shellcheck disable=SC2086
        kill -KILL $target_pids 2>/dev/null || true
      fi
    fi
  }

  release_port "$PORT"
  release_port "$ADMIN_PORT"
fi

cleanup() {
  if [[ -n "$ADMIN_PID" ]] && kill -0 "$ADMIN_PID" 2>/dev/null; then
    kill -TERM "$ADMIN_PID" 2>/dev/null || true
  fi
  if [[ -n "$DEV_PID" ]] && kill -0 "$DEV_PID" 2>/dev/null; then
    kill -TERM "$DEV_PID" 2>/dev/null || true
  fi
}

trap cleanup EXIT INT TERM

ensure_native_modules

echo "Generando cliente Prisma y aplicando migraciones..."
npm run prisma:generate 2>&1
echo ""
npm run migrate:deploy 2>&1
echo ""

echo "Compilando proceso principal de Electron..."
npm run build:electron-main 2>&1
echo ""

echo "Iniciando admin web..."
ADMIN_PORT="$ADMIN_PORT" npm run admin:server &
ADMIN_PID=$!

if command -v npx >/dev/null 2>&1; then
  npx wait-on "tcp:127.0.0.1:$ADMIN_PORT"
else
  sleep 2
fi

if ! kill -0 "$ADMIN_PID" 2>/dev/null; then
  echo "El admin web no pudo arrancar."
  exit 1
fi

echo "Admin web listo en http://127.0.0.1:$ADMIN_PORT"
echo "Iniciando desktop en modo desarrollo..."
npm run dev &
DEV_PID=$!

wait "$DEV_PID"
