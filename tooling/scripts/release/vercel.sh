#!/usr/bin/env bash
# Builds the website with the guide under /docs/ and /it/docs/ and the web app under /app/ for
# Vercel, whose GitHub app deploys every pull request as a preview and links it in a comment.
# preview-domain.sh then gives that preview the address pr-<number>.usestudy.app.
# vercel.json runs `install`, then `build`, and turns off deployments of main: the Landing
# workflow publishes the site once CI passes on main.
#
# Vercel picks the Bun release that wrote bun.lock, so install stops if it differs from the one
# the root package.json pins.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
cd "$root"

version=$(sed -n 's/.*"packageManager": "bun@\([^"]*\)".*/\1/p' package.json)

case "${1:-}" in
  install)
    if [[ $(bun --version) != "$version" ]]; then
      echo "Bun $(bun --version) is not the pinned $version" >&2
      exit 1
    fi
    bun install --frozen-lockfile
    ;;
  build)
    bun run landing-build --base /
    STUDY_DOCS_BASE=/ bun run --cwd apps/docs build
    cp -R apps/docs/out/docs apps/docs/out/_next apps/landing/dist/
    cp -R apps/docs/out/it/docs apps/landing/dist/it/
    bun run --cwd apps/web build --base /app/
    cp -R apps/web/dist apps/landing/dist/app
    ;;
  *)
    echo "usage: $0 install|build" >&2
    exit 64
    ;;
esac
