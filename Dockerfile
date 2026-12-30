# Two images from one file. Both listen on port 8080.
#   docker build --target static -t beltline:static .   the app alone, as plain files
#   docker build --target server -t beltline:server .   the app with its server, for shared plans
FROM node:24-slim AS source
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .

FROM source AS build-static
RUN npm run build:static

FROM source AS build-server
RUN npm run build:sync

# Runs without root, and keeps nothing. Files keep the mode they have here, which other users may not be able to read.
FROM nginxinc/nginx-unprivileged:stable-alpine AS static
COPY --chmod=644 docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=755 --from=build-static /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
  CMD ["wget", "-q", "--spider", "http://127.0.0.1:8080/"]

# Only the built files. There is nothing to install. It comes last, so it is also what a build without a target makes.
FROM node:24-slim AS server
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data
WORKDIR /app
COPY --chmod=755 --from=build-server /app/dist-sync ./
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
  CMD ["node", "-e", "fetch(`http://localhost:${process.env.PORT}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# SQLite is part of Node, which still calls it experimental at every start.
CMD ["node", "--disable-warning=ExperimentalWarning", "server.mjs"]
