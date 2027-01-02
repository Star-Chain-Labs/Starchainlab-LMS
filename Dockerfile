FROM node:20-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    openssl ca-certificates ffmpeg git \
    && rm -rf /var/lib/apt/lists/*

# package-lock me git+ssh link hai; container me SSH key nahi hoti, isliye https
RUN git config --global url."https://github.com/".insteadOf "ssh://git@github.com/"

WORKDIR /app
ENV SKIP_VOICE_SETUP=1

COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY scripts/setup-voice.mjs ./scripts/
RUN npm ci

COPY . .
RUN npx prisma generate && npm run build

ENV NODE_ENV=production
EXPOSE 3000 8090

CMD ["npm", "start"]
