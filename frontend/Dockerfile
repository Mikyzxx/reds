# Frontend NEXA (Next.js standalone)
FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Con output "standalone" las rewrites (/api y /ws → backend) se serializan en
# build time, así que BACKEND_URL tiene que llegar como ARG y no como env de
# runtime. El default apunta al servicio "backend" de docker-compose.
ARG BACKEND_URL=http://backend:8000
# NEXT_PUBLIC_* se inlinean en el bundle del cliente. Vacío = mismo origen: el
# navegador habla solo con el frontend y Next proxya /api y /ws al backend.
ARG NEXT_PUBLIC_API_URL=""
ARG NEXT_PUBLIC_WEB_URL=""
ENV BACKEND_URL=$BACKEND_URL \
    NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_WEB_URL=$NEXT_PUBLIC_WEB_URL

RUN npm run build

FROM node:22-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000

# server.js sirve public/ y .next/static/ si se copian dentro del standalone.
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public

USER node
EXPOSE 3000

CMD ["node", "server.js"]
