FROM node:22-alpine AS builder
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
# El postinstall de apps/api ejecuta `prisma generate`: necesita el schema antes del install.
COPY apps/api/prisma apps/api/prisma
COPY apps/api/prisma.config.ts apps/api/
RUN pnpm install --frozen-lockfile
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @fio/shared build \
 && pnpm --filter api exec prisma generate \
 && pnpm --filter api build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app ./
WORKDIR /app/apps/api
EXPOSE 3000
# Sin pnpm en runtime (pnpm 12 descarga su binario en cada arranque). `exec` deja a node
# como PID 1 para que reciba SIGTERM. migrate deploy usa DATABASE_URL_UNPOOLED (directa).
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && exec node dist/main.js"]
