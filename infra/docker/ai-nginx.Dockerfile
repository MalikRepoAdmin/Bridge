FROM nginx:stable-alpine

COPY infra/nginx/ai.conf /etc/nginx/conf.d/default.conf
COPY packages/ai/public /var/www/html/public
EXPOSE 8080
