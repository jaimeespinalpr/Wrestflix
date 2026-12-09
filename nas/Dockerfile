FROM node:22-alpine

RUN apk add --no-cache ffmpeg \
    && mkdir -p /thumbnails \
    && chmod 1777 /thumbnails

WORKDIR /app
