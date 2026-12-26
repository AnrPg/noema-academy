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
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
# the reviewed e-mail texts of the worker's notifications (TH1-NOT)
COPY i18n/email ./i18n/email
COPY i18n/inst-calendar ./i18n/inst-calendar
COPY i18n/inst-lti ./i18n/inst-lti
COPY docker/entrypoint.sh /usr/local/bin/noema
RUN find src -name '*.test.ts' -delete && chmod 0755 /usr/local/bin/noema
USER 1000:1000
EXPOSE 8787
ENTRYPOINT ["/usr/local/bin/noema"]
CMD ["api"]
