ARG OPENCLAW_IMAGE=ghcr.io/openclaw/openclaw:2026.12.15@sha256:53a39786e380ae9766459d790b593905bd39744edbb736e38de6da295df2f7d2
FROM ${OPENCLAW_IMAGE}

USER root
ARG DEBIAN_MIRROR=deb.debian.org
# OpenClaw manages the X11, VNC and D-Bus sessions on demand.
RUN set -eux; \
    sed -i -E "s#https?://deb.debian.org/#https://${DEBIAN_MIRROR}/#g" /etc/apt/sources.list.d/debian.sources; \
    apt-get -o Acquire::Retries=3 -o APT::Update::Error-Mode=any update; \
    DEBIAN_FRONTEND=noninteractive apt-get -o Acquire::Retries=3 install -y --no-install-recommends \
        tigervnc-standalone-server tigervnc-tools xauth x11-utils x11-xserver-utils \
        dbus-daemon dbus-x11 at-spi2-core \
        xfce4-session xfce4-settings xfce4-panel xfce4-appfinder xfwm4 xfdesktop4 thunar \
        adwaita-icon-theme fonts-noto-cjk fonts-noto-color-emoji \
        mousepad chromium; \
    rm -rf /var/lib/apt/lists/*; \
    for bin in Xtigervnc tigervncpasswd startxfce4 dbus-daemon chromium; do command -v "$bin"; done

ENV HOME=/home/node LANG=C.UTF-8 OPENCLAW_HOST_PORT=18789
# Docker copies this seed to a new named volume only. Retain edits on upgrades.
COPY --chown=node:node --chmod=0600 openclaw.json /home/node/.openclaw/openclaw.json
COPY --chmod=0755 desktop-chromium /usr/local/bin/desktop-chromium
COPY --chmod=0755 configure-chromium /usr/local/bin/configure-chromium
COPY openclaw.json /usr/local/share/desktop-defaults.json
COPY browser-policy.md /usr/local/share/browser-policy.md
RUN cat /usr/local/share/browser-policy.md >> /app/docs/reference/templates/AGENTS.md \
    && sed -i "s|^Exec=/usr/bin/chromium %U|Exec=/usr/local/bin/openclaw browser start|" /usr/share/applications/chromium.desktop
# Browser checks DISPLAY before launch. The launcher resolves the actual session.
ENV DISPLAY=:99
USER node
EXPOSE 18789
# Liveness can succeed while the Gateway still rejects client traffic.
HEALTHCHECK --interval=30s --timeout=10s --start-period=90s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:18789/startupz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "openclaw.mjs", "gateway", "--bind", "lan", "--port", "18789"]
