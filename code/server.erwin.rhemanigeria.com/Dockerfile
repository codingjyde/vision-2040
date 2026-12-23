FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# Build context is code/server.erwin.rhemanigeria.com/ only (see compose
# build.context). The access policy (corpus/governance/erwin-access-policy.json)
# lives at the repository root, outside this context, so it cannot be COPYed
# here. At runtime it is supplied by bind-mounting the repository root and
# setting ERWIN_ACCESS_POLICY_PATH (see compose.production.yml); main.ts
# honours that variable before its cwd-relative fallbacks. web/assets/erwin.css
# is inside this tree and is copied explicitly below.
FROM node:24-alpine AS production
ENV NODE_ENV=production
WORKDIR /app
# git is required at runtime by GitReadBoundary/GitWrite (execFile 'git').
RUN apk add --no-cache git
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/migrations ./migrations
COPY --from=build /app/web/assets ./dist/web/assets
USER node
CMD ["node", "dist/main.js"]
