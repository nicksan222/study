FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0 AS integration-base
COPY --from=oven/bun:1.4.4@sha256:1d22548f177f4ff38e0c15baa3c2c46c6c2060ba2d1bc573bb4720b407548f1d /usr/local/bin/bun /usr/local/bin/bun
RUN useradd --create-home --uid 1000 bun

# This image is private test infrastructure; no host desktop or user vault is mounted.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl dbus-x11 xvfb xauth zlib1g-dev \
    libgtk-3-0t64 libnss3 libasound2t64 libgbm1 libdrm2 libxss1 \
    libatk-bridge2.0-0t64 libcups2t64 libx11-xcb1 libxcomposite1 \
    libxdamage1 libxfixes3 libxrandr2 \
    && rm -rf /var/lib/apt/lists/*

FROM integration-base AS integration-obsidian
ARG OBSIDIAN_VERSION=1.15.0
RUN --mount=type=secret,id=trusted_ca \
    if [ -f /run/secrets/trusted_ca ]; then export CURL_CA_BUNDLE=/run/secrets/trusted_ca; fi; \
    architecture="$(dpkg --print-architecture)"; \
    case "$architecture" in \
      arm64) asset="Obsidian-${OBSIDIAN_VERSION}-arm64.AppImage"; digest="fb350986a6083f1a26330c297ba2bef8191d60f00f982d4b420c821aceaf04f5" ;; \
      amd64) asset="Obsidian-${OBSIDIAN_VERSION}.AppImage"; digest="1dd8cfb593deaa644101bdb4df65b159ed7985993b6572dd25fd1363459e91cc" ;; \
      *) exit 1 ;; \
    esac; \
    curl -fsSL --retry 4 --retry-delay 2 --connect-timeout 15 --max-time 120 \
      "https://github.com/obsidianmd/obsidian-releases/releases/download/v${OBSIDIAN_VERSION}/${asset}" -o /tmp/obsidian.AppImage \
    && echo "$digest  /tmp/obsidian.AppImage" | sha256sum --check - \
    && chmod +x /tmp/obsidian.AppImage \
    && cd /opt && /tmp/obsidian.AppImage --appimage-extract >/dev/null \
    && mv squashfs-root obsidian && chmod -R a+rX /opt/obsidian && rm /tmp/obsidian.AppImage

FROM integration-base AS integration-logseq
# The last release that keeps a graph as Markdown files. Upstream builds it for amd64 only, so
# other architectures get an empty directory and the Logseq tests say why they do not run.
ARG LOGSEQ_VERSION=0.10.15
RUN --mount=type=secret,id=trusted_ca \
    if [ -f /run/secrets/trusted_ca ]; then export CURL_CA_BUNDLE=/run/secrets/trusted_ca; fi; \
    if [ "$(dpkg --print-architecture)" != amd64 ]; then mkdir -p /opt/logseq; exit 0; fi; \
    curl -fsSL --retry 4 --retry-delay 2 --connect-timeout 15 --max-time 240 \
      "https://github.com/logseq/logseq/releases/download/${LOGSEQ_VERSION}/Logseq-linux-x64-${LOGSEQ_VERSION}.AppImage" -o /tmp/logseq.AppImage \
    && echo "8b911052f496d62c7ef0d4fc9c2b3a9861f607dc45ec6e2607bbc184327b25d1  /tmp/logseq.AppImage" | sha256sum --check - \
    && chmod +x /tmp/logseq.AppImage \
    && cd /opt && /tmp/logseq.AppImage --appimage-extract >/dev/null \
    && mv squashfs-root logseq && chmod -R a+rX /opt/logseq && rm /tmp/logseq.AppImage

FROM integration-base AS integration-markdown
COPY tooling/testing/integrations/providers/markdown/joplin/ /opt/markdown/
RUN --mount=type=secret,id=trusted_ca \
    if [ -f /run/secrets/trusted_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/trusted_ca; fi; \
    cd /opt/markdown && bun install --frozen-lockfile && chmod -R a+rX /opt/markdown \
    && rm -rf /root/.bun/install/cache

FROM integration-obsidian AS integrations
COPY --from=integration-logseq /opt/logseq /opt/logseq
COPY --from=integration-markdown /opt/markdown /opt/markdown
COPY --chown=bun:bun . /workspace/
WORKDIR /workspace
USER bun
RUN --mount=type=secret,id=trusted_ca,uid=1000 \
    if [ -f /run/secrets/trusted_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/trusted_ca; fi; \
    mkdir -p tooling/test-results && bun install --frozen-lockfile --ignore-scripts \
    && rm -rf /home/bun/.bun/install/cache
CMD ["sleep", "infinity"]
