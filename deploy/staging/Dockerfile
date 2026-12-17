# Staging / owner test copy: the app plus its own Postgres in one container.
# Fully separate from production. Data lives inside the container, so it is
# wiped whenever the service restarts or a free instance goes to sleep.
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql postgresql-contrib \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Migrations run at start-up (the database only exists inside the running container).
RUN npx next build
ENV NODE_ENV=production
# Always a demo copy: data in the "demo" schema, demo owner sign-in shown on the login page,
# no sample bookings (everything is entered through the app). No secrets are needed.
ENV DB_SCHEMA=demo DEMO_MODE=1 DEMO_SEED=blank
EXPOSE 10000
CMD ["sh", "deploy/staging/start.sh"]
