# syntax=docker/dockerfile:1
# Both stages use the same multi-arch digest of node:24-bookworm-slim so the
# image cannot drift with the tag. Refresh it deliberately (tag + digest).
FROM node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5 AS build

WORKDIR /app

ENV CI=true
RUN corepack enable && corepack prepare pnpm@11.1.1 --activate

# Manifests and lockfile first so the dependency layer is reused until one of
# them changes. scripts/ensure-pnpm.mjs is the root preinstall hook.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY scripts/ensure-pnpm.mjs scripts/ensure-pnpm.mjs
COPY artifacts/api-server/package.json artifacts/api-server/package.json
COPY lib/api-spec/package.json lib/api-spec/package.json
COPY lib/api-client-react/package.json lib/api-client-react/package.json
COPY lib/api-zod/package.json lib/api-zod/package.json
COPY scripts/package.json scripts/package.json
# lib/db is consumed through `file:` specifiers and has peer dependencies, so
# pnpm installs it as an injected (hard-linked) copy taken at install time.
# Its full source must be present before `pnpm install`; a package.json alone
# would leave an empty copy that the API build then resolves.
COPY lib/db lib/db

# Dependency build scripts run only for the packages approved in
# pnpm-workspace.yaml (allowBuilds / onlyBuiltDependencies: esbuild, the only
# dependency with an install script). strict-dep-builds fails the build if a
# new dependency needs an unapproved build script instead of skipping it.
RUN pnpm install --frozen-lockfile --config.strict-dep-builds=true

COPY . .

RUN pnpm exec tsc --build --force
RUN pnpm run build:compile
RUN pnpm prune --prod

FROM node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5 AS runtime

WORKDIR /app

ENV NODE_ENV=production

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/artifacts/api-server ./artifacts/api-server
COPY --from=build /app/lib ./lib
COPY --from=build /app/scripts/src/drugs-snapshot.json ./scripts/src/drugs-snapshot.json

# Run as the base image's unprivileged user. Files stay root-owned and
# read-only to the process; the server writes nothing under /app.
USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/healthz').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "--enable-source-maps", "artifacts/api-server/dist/index.mjs"]
