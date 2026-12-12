# Sport server: Node.js API + web UI + Claude Code CLI (for the coach)
FROM node:24-slim

ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data \
    HOME=/data/home \
    DISABLE_AUTOUPDATER=1 \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1

# Every layer of this image must stay under 100 MB (packed): the registry is behind Cloudflare, which refuses
# bigger uploads. So the big programs are NOT in the image: scripts/tools.js installs them into the data volume
# at each start (first start: a few minutes) and updates them there:
#   Claude Code CLI (the coach, logged in with your subscription via CLAUDE_CODE_OAUTH_TOKEN; no API key),
#   Chromium's headless shell and ffmpeg (3D flyover videos: Chromium draws the map frame by frame with
#   software WebGL, ffmpeg turns the frames into an MP4).
ENV TOOLS_DIR=/data/tools \
    PLAYWRIGHT_BROWSERS_PATH=/data/tools/ms-playwright \
    PATH=/data/tools/bin:/data/tools/claude/bin:$PATH

# Only the system libraries Chromium's headless shell needs (no X server, no Mesa: WebGL runs in SwiftShader),
# xz to unpack ffmpeg
RUN apt-get update && apt-get install -y --no-install-recommends \
      libasound2 libatk-bridge2.0-0 libatk1.0-0 libatspi2.0-0 libcairo2 libcups2 libdbus-1-3 libdrm2 libgbm1 \
      libglib2.0-0 libnspr4 libnss3 libpango-1.0-0 libx11-6 libxcb1 libxcomposite1 libxdamage1 libxext6 \
      libxfixes3 libxkbcommon0 libxrandr2 libfontconfig1 libfreetype6 fonts-dejavu-core fonts-liberation xz-utils \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
COPY scripts ./scripts
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY web ./web
RUN node scripts/vendor.js
# shown at the bottom of Settings, so you can see which version is running
ARG APP_VERSION=dev
ARG GIT_SHA=local
ENV SPORT_VERSION=$APP_VERSION SPORT_COMMIT=$GIT_SHA

# /data holds the database, uploaded photos/videos, Claude's config and the programs above. Mount it!
RUN mkdir -p /data/home && chmod -R 777 /data
VOLUME /data
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15m CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# first the programs in /data/tools (install or update), then the server
CMD ["sh", "-c", "node scripts/tools.js; exec node --disable-warning=ExperimentalWarning server/index.js"]
