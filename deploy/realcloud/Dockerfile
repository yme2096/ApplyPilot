# Build from the repository root. Keep credentials in runtime secrets only.
FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts frontend/tailwind.config.js frontend/postcss.config.js ./
COPY frontend/src ./src
ENV VITE_API_URL=/api VITE_CARDLESS=false VITE_REALCLOUD=true
# Use the existing system font fallbacks without contacting Google Fonts.
RUN sed -i '/^@import .*fonts\.googleapis\.com/d' src/ui/styles.css && npm run build

FROM maven:3.9.9-eclipse-temurin-21 AS api
WORKDIR /workspace
COPY backend/pom.xml ./
COPY deploy/realcloud/maven-settings.xml /workspace/maven-settings.xml
COPY backend/src/main ./src/main
COPY --from=web /web/dist/ ./src/main/resources/static/
RUN mvn -B -q -s /workspace/maven-settings.xml -Dmaven.test.skip=true package

FROM eclipse-temurin:21-jre-jammy AS jre
FROM python:3.12-slim-bookworm
WORKDIR /app
ENV JAVA_HOME=/opt/java/openjdk \
    SPRING_PROFILES_ACTIVE=realcloud \
    MALLOC_ARENA_MAX=2 \
    PYTHONDONTWRITEBYTECODE=1
COPY --from=jre /opt/java/openjdk /opt/java/openjdk
COPY worker/requirements.txt ./
RUN pip install --no-cache-dir --retries 5 --timeout 120 -r requirements.txt \
    && groupadd --system --gid 10001 applypilot \
    && useradd --system --uid 10001 --gid applypilot --home-dir /app applypilot
COPY --from=api /workspace/target/applypilot-api-*.jar /app/app.jar
COPY worker/app.py deploy/cardless/start.sh ./
RUN sed -i 's/\r$//' start.sh && chmod 0555 start.sh
USER 10001:10001
EXPOSE 10000
# Probe liveness without waking an idle database or spending Redis commands.
HEALTHCHECK --start-period=180s --interval=30s --timeout=5s --retries=3 \
    CMD ["python", "-IS", "-c", "import http.client,os,sys; c=http.client.HTTPConnection('127.0.0.1',int(os.getenv('PORT') or 10000),timeout=3); c.request('GET','/api/live'); sys.exit(c.getresponse().status != 200)"]
ENTRYPOINT ["/bin/bash", "/app/start.sh"]

