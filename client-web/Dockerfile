# Etapa 1: build de React
FROM node:20-alpine AS build
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY . .
RUN npm run build

# Etapa 2: servir con Nginx
FROM nginx:1.27-alpine

# Configuración SPA para soportar rutas como /cliente, /cajero, etc.
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Archivos estáticos generados por Vite
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
