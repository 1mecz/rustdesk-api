# Stage 1: install build tools and build the static pages (admin + web client) into dist/
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY build.mjs ./
COPY src ./src
RUN node build.mjs

# Stage 2: the server itself needs no npm packages
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY src/core.js ./src/core.js
COPY --from=build /app/dist ./dist
ENV PORT=21114 DATA_DIR=/data
VOLUME /data
EXPOSE 21114
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/admin-api/ping || exit 1
CMD ["node", "server/server.mjs"]
