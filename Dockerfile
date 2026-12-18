FROM node:24-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY index.js web.js ./
COPY web ./web
EXPOSE 3000
CMD ["node", "index.js"]
