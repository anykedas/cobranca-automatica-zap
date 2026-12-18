FROM node:22-alpine AS builder

WORKDIR /app
RUN apk add --no-cache openssl libc6-compat tzdata

COPY package*.json ./
COPY tsconfig.json ./
COPY prisma ./prisma/
RUN npm ci

COPY src ./src
RUN npx prisma generate
RUN npm run build

FROM node:22-alpine AS production

WORKDIR /app
RUN apk add --no-cache openssl libc6-compat tzdata

ENV NODE_ENV=production
ENV TZ=America/Sao_Paulo

COPY package*.json ./
COPY tsconfig.json ./
COPY prisma ./prisma/
RUN npm ci --omit=dev \
    && npm install --global tsx@4.19.1 prisma@5.22.0 \
    && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
COPY docker-entrypoint.sh ./

RUN mkdir -p /data/media \
    && chown node:node /data/media \
    && chmod 0700 /data/media \
    && chmod 0555 docker-entrypoint.sh

USER node

EXPOSE 4000
ENTRYPOINT ["./docker-entrypoint.sh"]
