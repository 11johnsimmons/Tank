FROM node:22-alpine
WORKDIR /app
COPY --chown=node:node package.json ./
COPY --chown=node:node lib ./lib
COPY --chown=node:node public ./public
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node docs/music-sha256.json ./docs/music-sha256.json
COPY --chown=node:node runtime ./runtime
RUN npm run build
USER node
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
CMD ["node","runtime/server.js"]
