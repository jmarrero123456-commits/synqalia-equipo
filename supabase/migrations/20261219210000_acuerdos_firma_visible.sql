-- Firma visible al estilo de las plataformas de firma (19/12/2026).
-- Cada firmante adopta su firma (un estilo manuscrito con su nombre o dibujada) y, al cerrar el acuerdo,
-- se estampa en el documento un sello «Firmado con Synqalia por» con la firma, la fecha y su identificador.
-- PostgreSQL estándar.

-- Identificador del documento (va en la cabecera de cada página) y huecos de firma del PDF generado
alter table public.acuerdos add column if not exists firma_cajas jsonb;
comment on column public.acuerdos.firma_cajas is
  'Sobre de firma: {"id": identificador impreso en cada página, "cajas": [{parte, pag, x, y, w, h}]} (coordenadas PDF del hueco de cada parte)';

-- Firma adoptada por cada firmante: imagen PNG (data URL) y cómo la hizo
alter table public.acuerdo_firmantes add column if not exists firma_img text;
alter table public.acuerdo_firmantes add column if not exists firma_tipo text;
alter table public.acuerdo_firmantes drop constraint if exists acuerdo_firmantes_firma_chk;
alter table public.acuerdo_firmantes add constraint acuerdo_firmantes_firma_chk check (
  (firma_tipo is null or firma_tipo in ('estilo', 'dibujo'))
  and (firma_img is null or (firma_img like 'data:image/png;base64,%' and length(firma_img) <= 400000))
);
