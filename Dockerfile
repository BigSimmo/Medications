FROM node:24-bookworm-slim AS build

WORKDIR /app

ENV CI=true
RUN corepack enable && corepack prepare pnpm@11.1.1 --activate

COPY . .

RUN pnpm install --frozen-lockfile --config.dangerously-allow-all-builds=true
RUN pnpm exec tsc --build --force
RUN LOCAL_CHECK_TYPECHECK_DONE=1 node scripts/build-workspace.mjs
RUN pnpm prune --prod

FROM node:24-bookworm-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/artifacts/api-server ./artifacts/api-server
COPY --from=build /app/lib ./lib
COPY --from=build /app/scripts/src/drugs-snapshot.json ./scripts/src/drugs-snapshot.json

EXPOSE 8080

CMD ["node", "--enable-source-maps", "artifacts/api-server/dist/index.mjs"]
