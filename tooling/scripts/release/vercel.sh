#!/usr/bin/env bash
# Builds the website with the guide under /docs/ and /it/docs/ and the web app under /app/ for
# Vercel, whose GitHub app deploys every pull request as a preview and links it in a comment.
# vercel.json runs `install`, then `build`, and turns off deployments of main: the
# Vercel job in ci.yml publishes the site once CI passes on main.
#
# Vercel's build machines ship different Bun patch releases. When theirs is not the one the root
# package.json pins, install fetches the pinned release and build uses it too. The platform package
# holds the binary itself; the `bun` package needs a postinstall script, which Bun blocks.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
cd "$root"

version=$(sed -n 's/.*"packageManager": "bun@\([^"]*\)".*/\1/p' package.json)
pinned="$HOME/.cache/study-bun-$version"
if [[ $(bun --version) != "$version" ]]; then
  export PATH="$pinned/node_modules/@oven/bun-linux-x64/bin:$PATH"
fi

case "${1:-}" in
  install)
    if [[ $(bun --version) != "$version" ]]; then
      mkdir -p "$pinned"
      echo '{}' >"$pinned/package.json"
      (cd "$pinned" && bun add --exact "@oven/bun-linux-x64@$version")
      hash -r
    fi
    if [[ $(bun --version) != "$version" ]]; then
      echo "Bun $(bun --version) is not the pinned $version" >&2
      exit 1
    fi
    bun install --frozen-lockfile
    ;;
  build)
    bun run landing-build
    bun run --cwd apps/docs build
    cp -R apps/docs/out/docs apps/docs/out/_next apps/landing/dist/
    cp -R apps/docs/out/it/docs apps/landing/dist/it/
    # Previews open with the coursework of `bun run seed`: the web app starts a new library from it.
    if [[ ${VERCEL_ENV:-} == preview ]]; then
      export VITE_SAMPLE_LIBRARY=sample-library.sqlite
    fi
    bun run --cwd apps/web build
    cp -R apps/web/dist apps/landing/dist/app
    if [[ -n ${VITE_SAMPLE_LIBRARY:-} ]]; then
      STUDY_DATABASE="$root/apps/landing/dist/app/$VITE_SAMPLE_LIBRARY" bun run seed
    fi
    ;;
  *)
    echo "usage: $0 install|build" >&2
    exit 64
    ;;
esac
