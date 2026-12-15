FROM mcr.microsoft.com/playwright:v1.64.1-noble
WORKDIR /app
COPY package.json ./package.json
COPY package-lock.json ./package-lock.json
RUN npm ci --omit=dev --no-audit --no-fund
COPY durable-json-store.mjs ./durable-json-store.mjs
COPY server.mjs ./server.mjs
ENV AP_BROWSER_EXECUTOR_PORT=8090
EXPOSE 8090
CMD ["node", "server.mjs"]
