FROM node:22-bookworm-slim AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci --no-audit
COPY client/ ./
RUN npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production
ENV BOARD_ASSET_DIR=/var/lib/whiteboard/assets
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev --no-audit
COPY server/ ./
COPY --from=client-build /app/client/dist /app/client/dist
RUN install -d -o node -g node /var/lib/whiteboard/assets
USER node
EXPOSE 5000
CMD ["node", "server.js"]
