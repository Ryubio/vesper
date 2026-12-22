#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${PORT:-4321}"
URL="http://127.0.0.1:${PORT}"
LOG_FILE="${APP_DIR}/data/server.log"

# Add common user tool paths without hardcoding any machine-specific Node version
export PATH="$HOME/.local/bin:$HOME/.lmstudio/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null 2>&1 && [ -d "$HOME/.nvm/versions/node" ]; then
  LATEST_NVM_BIN="$(ls -d "$HOME/.nvm/versions/node"/*/bin 2>/dev/null | sort -V | tail -n 1 || true)"
  if [ -n "${LATEST_NVM_BIN}" ]; then
    export PATH="${LATEST_NVM_BIN}:$PATH"
  fi
fi

mkdir -p "${APP_DIR}/data"
cd "${APP_DIR}"

if [ ! -d "${APP_DIR}/node_modules" ]; then
  echo "Bağımlılıklar kuruluyor..."
  npm install
fi

if [ ! -d "${APP_DIR}/dist" ]; then
  echo "Ön yüz derleniyor..."
  npm run build
fi

if ! curl -sf "${URL}/api/health" >/dev/null 2>&1; then
  echo "Vesper sunucusu başlatılıyor (${URL})..."
  nohup node "${APP_DIR}/server/index.js" >"${LOG_FILE}" 2>&1 &
  for _ in $(seq 1 25); do
    if curl -sf "${URL}/api/health" >/dev/null 2>&1; then
      break
    fi
    sleep 0.25
  done
fi

if command -v google-chrome >/dev/null 2>&1; then
  nohup google-chrome --app="${URL}" --class="Vesper" >/dev/null 2>&1 &
elif command -v chromium >/dev/null 2>&1; then
  nohup chromium --app="${URL}" --class="Vesper" >/dev/null 2>&1 &
elif command -v open >/dev/null 2>&1; then
  open "${URL}" >/dev/null 2>&1 &
else
  xdg-open "${URL}" >/dev/null 2>&1 &
fi

echo "Vesper açık: ${URL}"
