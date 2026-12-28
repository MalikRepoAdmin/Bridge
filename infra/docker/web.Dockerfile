FROM node:22-bookworm-slim AS build

WORKDIR /workspace
COPY . .
RUN corepack enable \
    && corepack prepare pnpm@10.26.0 --activate \
    && pnpm install --frozen-lockfile

ARG VITE_API_BASE_URL
ARG VITE_USE_MOCK=false
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_USE_MOCK=${VITE_USE_MOCK}
RUN pnpm --filter @bridge/web build

FROM nginx:stable-alpine
COPY infra/nginx/web.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
