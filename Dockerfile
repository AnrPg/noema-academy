# noema-api and noema-worker (docs/adr/029, 030, docs/API_SERVER.md): one image, `api` (default) or `worker`.
# Node runs the TypeScript sources directly (type stripping); only production dependencies are installed.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

FROM node:22-bookworm-slim
# the build's name, e.g. main-20261223135304+4484cfc (image.yml): shown in /healthz and the telemetry
ARG NOEMA_API_VERSION=0.0.0
ENV NODE_ENV=production PORT=8787 NOEMA_API_VERSION=${NOEMA_API_VERSION}
# a TrueType font for the PDF documents (transcripts in Greek and Cyrillic too: docs/adr/102)
RUN apt-get update && apt-get install -y --no-install-recommends fonts-liberation && rm -rf /var/lib/apt/lists/*
ENV NOEMA_PDF_FONT=/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
# the reviewed e-mail texts of the worker's notifications (TH1-NOT)
COPY i18n/email ./i18n/email
COPY i18n/inst-calendar ./i18n/inst-calendar
COPY i18n/inst-lti ./i18n/inst-lti
COPY i18n/inst-cred ./i18n/inst-cred
COPY docker/entrypoint.sh /usr/local/bin/noema
RUN find src -name '*.test.ts' -delete && chmod 0755 /usr/local/bin/noema
USER 1000:1000
EXPOSE 8787
ENTRYPOINT ["/usr/local/bin/noema"]
CMD ["api"]
