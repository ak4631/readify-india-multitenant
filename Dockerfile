# Build from the repository root; use compose.frontend.yaml for deployment.
FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# Prisma generation needs a syntactically valid URL, but makes no DB connection.
RUN DIRECT_URL=postgresql://build:build@localhost/build npm ci
COPY . .
# Next.js embeds API rewrites at build time. No credentials belong in build args.
ARG BACKEND_URL
RUN test -n "$BACKEND_URL" || (echo "Set BACKEND_URL to your deployed backend URL" >&2; exit 1)
RUN BACKEND_URL="$BACKEND_URL" npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
