# Sport server: Node.js API + web UI + Claude Code CLI (for the coach)
FROM node:24-slim

ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data \
    HOME=/data/home \
    DISABLE_AUTOUPDATER=1 \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1

# Claude Code CLI: the coach talks to Claude through it, logged in with your subscription
# (CLAUDE_CODE_OAUTH_TOKEN, created with `claude setup-token`). No API key needed.
RUN npm install -g @anthropic-ai/claude-code && npm cache clean --force

# 3D flyover videos are made here, not on the phone: Chromium's headless shell draws the map
# frame by frame (software WebGL), ffmpeg turns the frames into an MP4
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
COPY scripts ./scripts
RUN npm ci --omit=dev && npm cache clean --force
RUN npx playwright-core install --with-deps --only-shell chromium \
    && rm -rf /var/lib/apt/lists/* /root/.cache
COPY server ./server
COPY web ./web
RUN node scripts/vendor.js
# CI puts the signed Android APK + latest.json here; the app updates itself from it (empty in local builds)
COPY apk ./apk
ENV SPORT_APK_DIR=/app/apk
# shown at the bottom of Settings, so you can see which version is running
ARG APP_VERSION=dev
ARG GIT_SHA=local
ENV SPORT_VERSION=$APP_VERSION SPORT_COMMIT=$GIT_SHA

# /data holds the database, uploaded photos/videos and Claude's config. Mount it!
RUN mkdir -p /data/home && chmod -R 777 /data
VOLUME /data
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
