# syntax=docker/dockerfile:1
FROM node:22-alpine AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@12.30.1 --activate

COPY .npmrc package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY packages/ui ./packages/ui
COPY apps/cloud ./apps/cloud

RUN pnpm install --filter @xernerx/pulse-cloud... --no-frozen-lockfile
RUN pnpm --filter @xernerx/pulse-shared build

ARG NEXT_PUBLIC_RELAY_WS_URL=wss://relay.example.com
ENV NEXT_PUBLIC_RELAY_WS_URL=${NEXT_PUBLIC_RELAY_WS_URL}
ENV NEXT_OUTPUT_STANDALONE=true
ENV NEXT_TELEMETRY_DISABLED=1

RUN pnpm --filter @xernerx/pulse-cloud build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=4000
ENV HOSTNAME="0.0.0.0"

COPY --from=builder /app/apps/cloud/.next/standalone ./
COPY --from=builder /app/apps/cloud/.next/static ./apps/cloud/.next/static

EXPOSE 4000
CMD ["node", "apps/cloud/server.js"]
