FROM node:20-alpine
WORKDIR /usr/src/app

# Install deps
COPY package.json package-lock.json* ./
RUN npm ci --only=production || npm install --only=production

# Build
COPY tsconfig.json ./
COPY src ./src
RUN npm run build || true

ENV NODE_ENV=production
EXPOSE 4000
CMD ["node", "dist/server.js"]
