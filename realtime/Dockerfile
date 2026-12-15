# 실시간 서버 이미지. 운영 Compose(infra/compose.prod.yml)가 쓴다.
# 빌드: 저장소 루트에서 docker build -t tripcanvas-realtime realtime
# 값은 루트 .env가 아니라 컨테이너 환경 변수로 받는다.

FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src src
RUN npm run build

FROM node:24-alpine AS deps
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /src/node_modules node_modules
COPY --from=build /src/dist dist
COPY package.json ./
# node 이미지에 있는 루트가 아닌 사용자다.
USER node
EXPOSE 1234
CMD ["node", "dist/index.js"]
