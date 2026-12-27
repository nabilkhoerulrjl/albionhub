#!/usr/bin/env bash
set -euo pipefail

IMAGE=""
NAME=""
PORT=""
VOLUME=""
ENV_NAME=""
BRANCH=""
PREVIEW_SLUG=""
PREVIEW_MAP=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --image)        IMAGE="$2"; shift 2 ;;
    --name)         NAME="$2"; shift 2 ;;
    --port)         PORT="$2"; shift 2 ;;
    --volume)       VOLUME="$2"; shift 2 ;;
    --env)          ENV_NAME="$2"; shift 2 ;;
    --branch)       BRANCH="$2"; shift 2 ;;
    --preview-slug) PREVIEW_SLUG="$2"; shift 2 ;;
    --preview-map)  PREVIEW_MAP="$2"; shift 2 ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

if [[ -z "$IMAGE" || -z "$NAME" || -z "$PORT" || -z "$VOLUME" ]]; then
  echo "Usage: $0 --image <img:tag> --name <container> --port <host_port> --volume <vol> [--env <env>] [--branch <branch>]" >&2
  exit 1
fi

echo "[Deploy] Ensuring persistent volume: ${VOLUME}"
docker volume create "${VOLUME}" >/dev/null

echo "[Deploy] Replacing container: ${NAME} on 127.0.0.1:${PORT} -> 3001"
docker rm -f "${NAME}" >/dev/null 2>&1 || true

ENV_FILE_ARG=()
if [[ -f /etc/albionhub/env ]]; then
  echo "[Deploy] Loading optional VPS env file: /etc/albionhub/env"
  ENV_FILE_ARG=(--env-file /etc/albionhub/env)
fi

docker run -d \
  --name "${NAME}" \
  --restart unless-stopped \
  --label "app=albionhub" \
  --label "env=${ENV_NAME}" \
  --label "branch=${BRANCH}" \
  -p "127.0.0.1:${PORT}:3001" \
  -v "${VOLUME}:/app/data" \
  -e "NODE_ENV=production" \
  -e "PORT=3001" \
  -e "DB_PATH=/app/data/albionhub.db" \
  -e "STATIC_DIR=/app/public" \
  "${ENV_FILE_ARG[@]}" \
  "${IMAGE}" >/dev/null

echo "[Deploy] Waiting for health check at http://127.0.0.1:${PORT}/api/health ..."
HEALTHY=0
for i in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
    HEALTHY=1
    break
  fi
  sleep 1.5
done

if [[ "$HEALTHY" -ne 1 ]]; then
  echo "[Deploy] ERROR: Container ${NAME} failed health check! Recent logs:" >&2
  docker logs --tail 40 "${NAME}" >&2 || true
  exit 1
fi

echo "[Deploy] Health check PASSED for ${NAME} (127.0.0.1:${PORT})"

# Register dynamic feature preview in host Nginx map if writable
if [[ -n "$PREVIEW_SLUG" && -n "$PREVIEW_MAP" ]]; then
  if [[ -w "$PREVIEW_MAP" ]] || [[ -w "$(dirname "$PREVIEW_MAP")" ]]; then
    touch "$PREVIEW_MAP"
    TMP_MAP="$(mktemp)"
    grep -vE "^${PREVIEW_SLUG}[[:space:]]+" "$PREVIEW_MAP" > "$TMP_MAP" || true
    echo "${PREVIEW_SLUG} ${PORT};" >> "$TMP_MAP"
    mv "$TMP_MAP" "$PREVIEW_MAP"
    chmod 644 "$PREVIEW_MAP"
    if command -v nginx >/dev/null 2>&1; then
      sudo -n nginx -t >/dev/null 2>&1 && sudo -n systemctl reload nginx && echo "[Deploy] Reloaded Nginx preview map (${PREVIEW_SLUG} -> ${PORT})" || echo "[Deploy] Note: Updated ${PREVIEW_MAP}; run 'sudo systemctl reload nginx' if sudoers reload is not configured."
    fi
  else
    echo "[Deploy] Note: ${PREVIEW_MAP} is not writable by Jenkins; container is live on 127.0.0.1:${PORT}."
  fi
fi
