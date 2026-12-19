#!/usr/bin/env bash
# Builds the website with the web app under /app/ for Vercel, whose GitHub app deploys every
# pull request as a preview and links it in a comment. vercel.json runs `install`, then `build`.
#
# Vercel's build image ships its own Bun release and no npm, so this uses that Bun to install the
# one the root package.json pins and puts it first on PATH for both steps and their scripts.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
cd "$root"

version=$(sed -n 's/.*"packageManager": "bun@\([^"]*\)".*/\1/p' package.json)
pinned="$HOME/.cache/study-pinned-bun"
export PATH="$pinned/node_modules/.bin:$PATH"

case "${1:-}" in
  install)
    mkdir -p "$pinned"
    echo '{}' >"$pinned/package.json"
    (cd "$pinned" && bun add --no-save "bun@$version")
    bun --version
    bun install --frozen-lockfile
    ;;
  build)
    bun run landing-build --base /
    bun run --cwd apps/web build --base /app/
    cp -R apps/web/dist apps/landing/dist/app
    ;;
  *)
    echo "usage: $0 install|build" >&2
    exit 64
    ;;
esac
