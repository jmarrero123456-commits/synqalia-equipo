# Imagen oficial de Playwright (Chromium y dependencias incluidas). Mismo número de versión que package.json.
FROM mcr.microsoft.com/playwright:v1.66.1-noble
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY src ./src
COPY maxneo-informes.json ./
# Sin privilegios: el usuario «pwuser» viene en la imagen.
RUN mkdir -p /datos && chown pwuser /datos
USER pwuser
ENV DATOS=/datos TZ=Europe/Madrid
CMD ["node", "src/maxneo.js"]
