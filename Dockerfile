FROM node:22-alpine
WORKDIR /app
COPY package.json build.mjs ./
COPY src ./src
COPY server ./server
RUN node build.mjs
ENV PORT=21114 DATA_DIR=/data
VOLUME /data
EXPOSE 21114
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:21114/admin-api/ping || exit 1
CMD ["node", "server/server.mjs"]
