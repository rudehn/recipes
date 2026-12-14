# syntax=docker/dockerfile:1
# Build the SPA, then serve it (and proxy /api to the backend) with
# unprivileged nginx so the container runs with all capabilities dropped.
FROM node:24-alpine AS build
WORKDIR /app
# The @rudehn/* packages come from GitHub Packages; the token is a build
# secret, exposed to this one step only and never written to a layer.
COPY package.json package-lock.json .npmrc ./
RUN --mount=type=secret,id=github_token,env=GITHUB_TOKEN,required=true npm ci
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
