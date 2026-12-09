FROM node:24-alpine
WORKDIR /app
COPY index.html manifest.webmanifest ./
COPY icons ./icons
COPY css ./css
COPY js ./js
COPY datos ./datos
COPY server ./server
ENV PORT=8080 \
    DB_PATH=/data/nochebuena.db \
    NODE_NO_WARNINGS=1
RUN mkdir -p /data && chown node:node /data
EXPOSE 8080
USER node
CMD ["node", "server/server.mjs"]
