# Optional dedicated WebSocket game server for RUCK RUSH.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY src/shared ./src/shared
COPY server ./server
COPY tsconfig.json ./
ENV PORT=8787
EXPOSE 8787
CMD ["npx", "tsx", "server/index.ts"]
