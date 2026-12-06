FROM node:22-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json ./
RUN pnpm install --prod

FROM base AS runner
ENV NODE_ENV=production
ENV PORT=3000
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 quizarena
WORKDIR /app
COPY --from=deps --chown=quizarena:nodejs /app/node_modules ./node_modules
COPY --chown=quizarena:nodejs frontend ./frontend
COPY --chown=quizarena:nodejs server ./server
COPY --chown=quizarena:nodejs scripts ./scripts
COPY --chown=quizarena:nodejs supabase ./supabase
COPY --chown=quizarena:nodejs server.mjs package.json ./
USER quizarena
EXPOSE 3000
CMD ["node", "server.mjs"]
