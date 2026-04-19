FROM node:22-alpine
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

COPY package.json pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY prisma ./prisma
COPY packages ./packages
COPY apps/backend ./apps/backend
COPY apps/frontend/package.json ./apps/frontend/

RUN pnpm install
RUN pnpm --filter @beauty-salon/types build
RUN pnpm --filter @beauty-salon/utils build
RUN pnpm exec prisma generate --schema ./prisma/schema.prisma
RUN pnpm --filter @beauty-salon/backend run build

ENV NODE_ENV=production
EXPOSE 4000

CMD ["sh", "-c", "pnpm exec prisma migrate deploy --schema ./prisma/schema.prisma && node apps/backend/dist/index.js"]
