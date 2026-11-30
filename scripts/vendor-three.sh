#!/usr/bin/env bash
# Re-vendor the subset of three.js that the built-in theme imports.
# Usage: scripts/vendor-three.sh [version]   (needs npm + tar)
#
# Only the files listed below are copied. If a theme needs another addon, add its
# path here (and anything it imports) or let that theme import it from a CDN.
set -euo pipefail

VERSION="${1:-0.166.1}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/third_party/three@$VERSION"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

(cd "$TMP" && npm pack --silent "three@$VERSION" >/dev/null && tar xzf "three-$VERSION.tgz")
SRC="$TMP/package"

FILES=(
  LICENSE
  build/three.module.js
  examples/jsm/loaders/GLTFLoader.js
  examples/jsm/loaders/DRACOLoader.js
  examples/jsm/utils/BufferGeometryUtils.js
  examples/jsm/libs/draco/draco_decoder.js
  examples/jsm/libs/draco/draco_decoder.wasm
  examples/jsm/libs/draco/draco_wasm_wrapper.js
)

rm -rf "$DEST"
for f in "${FILES[@]}"; do
  mkdir -p "$DEST/$(dirname "$f")"
  cp "$SRC/$f" "$DEST/$f"
done
echo "vendored three@$VERSION into $DEST"
