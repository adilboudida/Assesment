FROM node:24-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production MYCHART_HOST=0.0.0.0
# Only the demo server needs ws. Keep the compiler and browser tools out of the image.
COPY --from=dependencies /app/node_modules/ws ./node_modules/ws
COPY package.json server.js ./
COPY src ./src
COPY demo ./demo
USER node
CMD ["node", "server.js"]
