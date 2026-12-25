# syntax=docker/dockerfile:1
FROM node:22-alpine AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@12.30.1 --activate

COPY .npmrc package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY packages/relay-core ./packages/relay-core
COPY services/relay ./services/relay

RUN pnpm install --filter @xernerx/pulse-relay... --no-frozen-lockfile
RUN pnpm --filter @xernerx/pulse-shared build
RUN pnpm --filter @xernerx/pulse-relay-core build
RUN pnpm --filter @xernerx/pulse-relay build
RUN pnpm --filter @xernerx/pulse-relay --prod deploy /prod/relay

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5000
ENV HOST=0.0.0.0

COPY --from=builder /prod/relay ./

EXPOSE 5000
CMD ["node", "dist/index.js"]
