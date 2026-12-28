FROM node:22-bookworm-slim

WORKDIR /workspace

COPY . .
RUN corepack enable \
    && corepack prepare pnpm@10.26.0 --activate \
    && pnpm install --frozen-lockfile \
    && DATABASE_URL=postgresql://bridge:bridge-ci@localhost:5432/bridge pnpm --filter @bridge/database prisma:generate \
    && chown -R node:node /workspace

USER node
ENV NODE_ENV=production

CMD ["pnpm", "--filter", "@bridge/api", "exec", "tsx", "src/index.ts"]
