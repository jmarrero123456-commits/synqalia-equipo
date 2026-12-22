# Librerías de terceros (copias locales, sin depender de CDN)

Se cargan solo al previsualizar un adjunto en el Correo (buzon.js).

- `pdfjs/` — pdf.js 4.4.168 (Mozilla, Apache-2.0): PDF en el móvil.
- `xlsx.full.min.js` — SheetJS 0.20.3 (Apache-2.0, paquete npm @e965/xlsx): Excel y CSV.
- `mammoth.browser.min.js` — mammoth 1.8.0 (BSD-2-Clause): Word (.docx).

- `autofirma/autoscript.js` — cliente JavaScript de @firma / AutoFirma 1.10.1 (Gobierno de España, CTT; licencia GPL 2+ / EUPL 1.1; https://github.com/ctt-gob-es/clienteafirma). Se carga solo al pulsar «Firmar» en un PDF (firma.js) y habla con AutoFirma en el propio ordenador.
- `pdf-lib.esm.min.js` — pdf-lib 1.17.1 (MIT): sello «Visto bueno» en las facturas y certificaciones de obra (Xima), en el propio navegador.
- `qrcode.js` — qrcode-generator 1.4.4 (MIT, Kazuhiko Arase; paquete npm qrcode-generator, con `export default` en lugar del envoltorio UMD): QR de los carteles para pedir reseñas (resenas-gestion.js).
- `maplibre/` — MapLibre GL JS 6.23.1 (BSD-3-Clause): mapa de salones de Locations (resenas-mapa.js). Se carga solo al abrir el mapa. Calles: OpenFreeMap (datos © OpenStreetMap); el servidor de teselas se cambia en una sola constante.
- `provincias-es.json` — contorno simplificado de las provincias (es-atlas, datos del IGN, CC BY 4.0): para saber en qué provincia cae un salón.
