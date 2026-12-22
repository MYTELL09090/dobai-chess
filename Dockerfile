
FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y \
    stockfish \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

ENV STOCKFISH_PATH=/usr/games/stockfish

EXPOSE 3000

CMD ["node", "server.js"]
