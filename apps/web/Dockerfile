FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG VITE_REAL_AUTH_ENABLED=false
ARG VITE_PERSONAL_DOCUMENTS_ENABLED=false
ARG VITE_DOCUMENT_READS_ENABLED=false
ARG VITE_COURSE_DOCUMENT_WRITES_ENABLED=false
ARG VITE_EVALUATION_MANAGEMENT_ENABLED=false
ARG VITE_STORAGE_QUOTA_ENABLED=false
ARG VITE_PUBLIC_API_BASE_URL=
ENV VITE_REAL_AUTH_ENABLED=${VITE_REAL_AUTH_ENABLED}
ENV VITE_PERSONAL_DOCUMENTS_ENABLED=${VITE_PERSONAL_DOCUMENTS_ENABLED}
ENV VITE_DOCUMENT_READS_ENABLED=${VITE_DOCUMENT_READS_ENABLED}
ENV VITE_COURSE_DOCUMENT_WRITES_ENABLED=${VITE_COURSE_DOCUMENT_WRITES_ENABLED}
ENV VITE_EVALUATION_MANAGEMENT_ENABLED=${VITE_EVALUATION_MANAGEMENT_ENABLED}
ENV VITE_STORAGE_QUOTA_ENABLED=${VITE_STORAGE_QUOTA_ENABLED}
ENV VITE_PUBLIC_API_BASE_URL=${VITE_PUBLIC_API_BASE_URL}
RUN npm run build

FROM nginx:1.28-alpine
RUN sed -i 's/worker_processes[[:space:]]*auto;/worker_processes 1;/' /etc/nginx/nginx.conf
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --chmod=755 docker-entrypoint.d/15-gateway-config.envsh /docker-entrypoint.d/15-gateway-config.envsh
ENV GATEWAY_UPSTREAM=http://kong:8000
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1/healthz || exit 1
