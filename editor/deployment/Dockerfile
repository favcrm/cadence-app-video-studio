FROM node:22.23.2-bookworm-slim@sha256:48e4b67d85f87bd551df43704e24d252f56cc5f8e9718841aace50f19948f0f9
WORKDIR /opt/video-studio
RUN corepack enable && corepack prepare pnpm@10.30.3 --activate
COPY --chmod=0644 package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY --chmod=0644 index.html main.jsx shell.css vite.config.mjs server.mjs hosted.mjs ./
RUN pnpm build
ENV NODE_ENV=production HOSTED_BIND=0.0.0.0 PORT=8080
USER node
EXPOSE 8080
CMD ["node", "hosted.mjs"]
