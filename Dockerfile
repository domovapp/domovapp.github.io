# Domovapp Server. Упътване: docs/server.md
FROM --platform=$BUILDPLATFORM node:24-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build:server

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=8080 TZ=Europe/Sofia DOMOVAPP_DOCKER=1
COPY --from=build /src/build ./build
COPY package.json LICENSE NOTICE ./
COPY server ./server
COPY src/lib/core ./src/lib/core
COPY src/lib/store/people.ts ./src/lib/store/people.ts
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server/main.ts"]
