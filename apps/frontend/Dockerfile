FROM node:22-alpine AS build
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

COPY package.json pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY prisma ./prisma
COPY packages ./packages
COPY apps/backend/package.json ./apps/backend/
COPY apps/frontend ./apps/frontend

ARG VITE_API_URL=
ENV VITE_API_URL=$VITE_API_URL

RUN pnpm install
RUN pnpm --filter @beauty-salon/types build
RUN pnpm --filter @beauty-salon/utils build
RUN pnpm --filter @beauty-salon/frontend run build

FROM nginx:1.27-alpine
COPY apps/frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/frontend/dist /usr/share/nginx/html
EXPOSE 80
