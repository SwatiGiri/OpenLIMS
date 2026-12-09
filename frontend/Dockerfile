FROM node:24-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .

FROM dependencies AS build
RUN npm run build

FROM dependencies AS development
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]
