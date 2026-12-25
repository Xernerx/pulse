FROM node:22-alpine AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@12.30.1 --activate

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/device-core/package.json packages/device-core/
COPY clients/headless/package.json clients/headless/

RUN pnpm install --frozen-lockfile

COPY packages/shared packages/shared
COPY packages/device-core packages/device-core
COPY clients/headless clients/headless

RUN pnpm --filter @xernerx/pulse-shared build \
 && pnpm --filter @xernerx/pulse-device-core build \
 && pnpm --filter @xernerx/pulse-headless build

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PULSE_WEB_UI=true
ENV PULSE_WEB_HOST=0.0.0.0
ENV PULSE_WEB_PORT=4050

COPY --from=builder /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=builder /app/packages/device-core/package.json ./packages/device-core/
COPY --from=builder /app/packages/device-core/dist ./packages/device-core/dist
COPY --from=builder /app/packages/device-core/node_modules ./packages/device-core/node_modules
COPY --from=builder /app/clients/headless/package.json ./clients/headless/
COPY --from=builder /app/clients/headless/dist ./clients/headless/dist
COPY --from=builder /app/clients/headless/node_modules ./clients/headless/node_modules

VOLUME ["/etc/xernerx-pulse"]
EXPOSE 4050

CMD ["node", "clients/headless/dist/index.js"]
