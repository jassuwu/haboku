# Builds the client and bundles the server; the final image holds only Bun, one JS file and dist/.
FROM oven/bun:1-alpine AS build
WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
RUN bun run build \
 && bun build src/server/index.ts --target=bun --minify --outfile=server.js

FROM oven/bun:1-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DIST=/app/dist
COPY --from=build --chown=bun:bun /app/server.js ./
COPY --from=build --chown=bun:bun /app/dist ./dist
USER bun
EXPOSE 8080
CMD ["bun", "server.js"]
