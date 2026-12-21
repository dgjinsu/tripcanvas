# 화면 이미지. 빌드 결과를 Nginx에 담는다. 운영 Compose(infra/compose.prod.yml)가 쓴다.
# 빌드: 저장소 루트에서 docker build --build-arg VITE_KAKAO_JS_KEY=... -t tripcanvas-web web
#
# 이 이미지 혼자 띄우면 8080에서 화면만 내준다(아래 nginx.conf).
# 운영에서는 infra/nginx/의 설정이 이 설정을 덮어써 HTTPS와 API·실시간 서버 넘기기를 더한다.

FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# VITE_로 시작하는 값은 빌드할 때 화면 코드에 박힌다. 비밀 값을 넘기지 않는다.
ARG VITE_KAKAO_JS_KEY=""
ENV VITE_KAKAO_JS_KEY=${VITE_KAKAO_JS_KEY}
# 약관, 개인정보 처리방침, 도움말의 운영자 값(결정 0090). 비우면 그 줄을 숨긴다.
ARG VITE_OPERATOR_NAME=""
ARG VITE_CONTACT_EMAIL=""
ARG VITE_HOSTING_PROVIDER=""
ENV VITE_OPERATOR_NAME=${VITE_OPERATOR_NAME} \
    VITE_CONTACT_EMAIL=${VITE_CONTACT_EMAIL} \
    VITE_HOSTING_PROVIDER=${VITE_HOSTING_PROVIDER}
RUN npm run build

# 루트가 아닌 사용자(nginx, uid 101)로 돈다. 그래서 80·443 대신 8080·8443을 받는다.
FROM nginxinc/nginx-unprivileged:1.31-alpine
# 운영에서는 컨테이너가 뜰 때 이 파일을 템플릿으로 덮어쓰므로 nginx 사용자가 주인이어야 한다.
COPY --chown=101:101 nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 8080
