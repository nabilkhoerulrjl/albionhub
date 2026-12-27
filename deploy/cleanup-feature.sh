#!/usr/bin/env bash
set -euo pipefail

SLUG="${1:-}"
PREVIEW_MAP="${2:-/etc/nginx/conf.d/albionhub-previews.map}"

if [[ -z "$SLUG" ]]; then
  echo "Usage: $0 <feature-slug> [preview-map-path]" >&2
  echo "Example: $0 refining" >&2
  exit 1
fi

CONTAINER="albionhub-feat-${SLUG}"
VOLUME="albionhub_feat_${SLUG}_data"

echo "[Cleanup] Removing container ${CONTAINER} ..."
docker rm -f "${CONTAINER}" >/dev/null 2>&1 || true

echo "[Cleanup] Removing volume ${VOLUME} ..."
docker volume rm "${VOLUME}" >/dev/null 2>&1 || true

if [[ -f "$PREVIEW_MAP" && -w "$PREVIEW_MAP" ]]; then
  TMP_MAP="$(mktemp)"
  grep -vE "^${SLUG}[[:space:]]+" "$PREVIEW_MAP" > "$TMP_MAP" || true
  mv "$TMP_MAP" "$PREVIEW_MAP"
  chmod 644 "$PREVIEW_MAP"
  if command -v nginx >/dev/null 2>&1; then
    sudo -n nginx -t >/dev/null 2>&1 && sudo -n systemctl reload nginx || true
  fi
  echo "[Cleanup] Removed ${SLUG} from ${PREVIEW_MAP}"
fi

echo "[Cleanup] Done."
