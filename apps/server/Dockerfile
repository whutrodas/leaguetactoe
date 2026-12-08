# Game server image. Build from the repository root (fly.toml does):
#   docker build -f apps/server/Dockerfile .

FROM node:22-slim AS build
WORKDIR /app

# Every workspace manifest is needed so `npm ci` can read the lockfile, but
# only the server's dependencies are installed, plus the root's devDependencies
# (TypeScript lives there).
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/data/package.json packages/data/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/e2e/package.json apps/e2e/
RUN npm ci -w @leaguetactoe/server --include-workspace-root

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/data packages/data
COPY apps/server apps/server
RUN npm run build -w @leaguetactoe/shared -w @leaguetactoe/data -w @leaguetactoe/server

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/data/package.json packages/data/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/e2e/package.json apps/e2e/
RUN npm ci --omit=dev -w @leaguetactoe/server && npm cache clean --force

COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/packages/data/dist packages/data/dist
# The server reads the champion dataset from here at startup.
COPY packages/data/data packages/data/data
COPY --from=build /app/apps/server/dist apps/server/dist

USER node
WORKDIR /app/apps/server
EXPOSE 8080
CMD ["node", "dist/index.js"]
