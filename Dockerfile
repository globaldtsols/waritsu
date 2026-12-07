# syntax=docker/dockerfile:1
# ローカル実行環境のコンテナ化（Issue #141）。
# app（next start）と worker（tsx で worker/index.ts）はこのイメージを共有し、コマンドだけが異なる。
# クラウド展開でも同じコンテナ形で動かす前提（本番パイプラインは #126 で別途管理）。
# シークレットはイメージへ焼き込まない（.dockerignore が .env.local を除外。実行時に compose の env_file で注入）。
FROM node:24-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# build 時必須（page data 収集が src/server/db.ts を import するため）。ダミー値をデフォルトにし、
# DB へ接続するパイプラインでは --build-arg で上書き可能にする。実行時の値は compose の environment が注入する。
ARG DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build
ENV DATABASE_URL=$DATABASE_URL
RUN npm run build

FROM node:24-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PATH=/app/node_modules/.bin:$PATH
# devDependencies も残す: worker と scripts（auth:generate 等）は tsx で TypeScript source を実行するため。
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/next.config.ts ./next.config.ts
COPY --from=build /app/tsconfig.json ./tsconfig.json
COPY --from=build /app/src ./src
COPY --from=build /app/worker ./worker
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/db ./db
USER node
EXPOSE 3000
# npm start ではなく next バイナリを直接起動し、SIGTERM/SIGINT がサーバープロセスへ届くようにする。
CMD ["next", "start", "--hostname", "0.0.0.0"]
