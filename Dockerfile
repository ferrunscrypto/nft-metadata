FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --production
COPY index.js metadata.json ./
EXPOSE 5999
CMD ["node", "index.js"]
