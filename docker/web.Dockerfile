# noema-web (docs/adr/017, docs/API_SERVER.md): the app and the Claude connector, served from the cluster instead of Netlify.
# The build stage runs what Netlify ran (netlify.toml): tools/build.py site and the pinned Pyodide runtime; the runtime
# stage serves dist/site and dist/functions with src/composition/web-node.ts (node: modules only).
FROM node:22-bookworm AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
ARG COMMIT_REF=
# the addresses the image is served at: the plugin downloads are built for each (src/composition/web-node.ts picks one)
ARG NOEMA_SITE_URLS=https://staging.noema-academy.com,https://noema-academy.com
ENV COMMIT_REF=${COMMIT_REF} NOEMA_SITE_URLS=${NOEMA_SITE_URLS}
COPY . .
RUN python3 tools/build.py site \
 && (timeout 600 python3 tools/fetch_pyodide.py --cache /tmp/noema-pyodide \
     || echo 'py-module@1: Pyodide could not be fetched; Python activities show their fallback')

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=8080 NOEMA_WEB_ROOT=/app/dist
WORKDIR /app
COPY --from=build /src/dist/site ./dist/site
COPY --from=build /src/dist/functions ./dist/functions
COPY src/composition/web-node.ts ./web-node.ts
USER 1000:1000
EXPOSE 8080
CMD ["node", "--experimental-strip-types", "--no-warnings", "web-node.ts"]
