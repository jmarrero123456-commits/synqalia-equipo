"""Copia sq-bar.css dentro de mi.html, index.html y xima.html (bloque <style id="sq-bar-css">).
La franja de arriba no depende así de ningún archivo aparte: siempre sale bien, aunque la tablet
tenga guardada una copia vieja o fallida. Ejecutar después de cambiar sq-bar.css:  python3 tools/barra.py
También pone el logo (icons/logo.svg, ver tools/marca.py) en la franja, en las páginas sueltas, entre <!--logo--> y <!--/logo-->,
y en el acceso y los menús, entre <!--logo-nombre--> y <!--/logo-nombre-->. El logo nunca se escribe a mano en una página.
Las pantallas internas que no son un módulo (Acuerdos, Seguridad, aprobación de obra) llevan la franja entera, copiada de
index.html: logo, sobre, campana, «Ver como» y Mi trabajo | Equipo | Xima, para que siempre haya salida. Van en CON_FRANJA."""
import re, pathlib
from marca import NOMBRE, logo
NOMBRE_SVG, Q_SVG = logo()
raiz = pathlib.Path(__file__).resolve().parent.parent
css = (raiz / 'sq-bar.css').read_text().strip()
bloque = '<style id="sq-bar-css">\n' + css + '\n</style>'
for nombre in ('mi.html', 'index.html', 'xima.html'):
    p = raiz / nombre; t = p.read_text()
    if '<style id="sq-bar-css">' in t:
        t = re.sub(r'<style id="sq-bar-css">.*?</style>', lambda m: bloque, t, count=1, flags=re.S)
    else:
        n = t.count('<link rel="stylesheet" href="sq-bar.css?v=')
        assert n == 1, (nombre, n)
        t = re.sub(r'<link rel="stylesheet" href="sq-bar\.css\?v=[^"]*">', lambda m: bloque, t, count=1)
    t, n = re.subn(r'<a class="sq-logo"[^>]*>.*?</a>', lambda m: f'<a class="sq-logo" href="mi.html" aria-label="{NOMBRE}">{NOMBRE_SVG}{Q_SVG}</a>', t, flags=re.S)
    assert n == 1, (nombre, n)
    t = re.sub(r'<!--logo-nombre-->.*?<!--/logo-nombre-->', lambda m: '<!--logo-nombre-->' + NOMBRE_SVG + '<!--/logo-nombre-->', t, flags=re.S)
    p.write_text(t); print('ok', nombre)

# Logo de las páginas sueltas: mismas reglas .sq-logo de la franja (con más peso, para que el estilo de la página no lo cambie)
reglas = [l for l in css.split('@media')[0].splitlines() if l.startswith('.sq-logo')]
assert len(reglas) == 4, reglas
LETRA = '<link id="sq-logo-font" rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=block">'
logo_css = '<style id="sq-logo-css">\n' + '\n'.join(l.replace('.sq-logo', '.sq-logo.sq-logo', 1) for l in reglas) + '\n</style>'
CON_ENLACE = ('ver.html',)
SIN_ENLACE = ('proveedores.html', 'portal-franquiciado-provalliance.html', 'formacion.html')  # las ve gente de fuera (las de marca.APARTE conservan su logo)
for nombre in CON_ENLACE + SIN_ENLACE:
    p = raiz / nombre; t = p.read_text()
    abre, cierra = ('<a class="sq-logo" href="mi.html" aria-label="' + NOMBRE + '">', '</a>') if nombre in CON_ENLACE else ('<span class="sq-logo" role="img" aria-label="' + NOMBRE + '">', '</span>')
    t, n = re.subn(r'<!--logo-->.*?<!--/logo-->', lambda m: '<!--logo-->' + abre + NOMBRE_SVG + cierra + '<!--/logo-->', t, flags=re.S)
    assert n == 1, (nombre, n)
    if '<style id="sq-logo-css">' in t: t = re.sub(r'<style id="sq-logo-css">.*?</style>', lambda m: logo_css, t, count=1, flags=re.S)
    else: t = t.replace('</head>', logo_css + '\n</head>', 1)
    if 'id="sq-logo-font"' in t: t = re.sub(r'<link id="sq-logo-font"[^>]*>', lambda m: LETRA, t, count=1)
    else: t = t.replace('<style', LETRA + '\n<style', 1)
    p.write_text(t); print('ok', nombre)

# Franja entera en las pantallas internas sueltas
CON_FRANJA = {'acuerdos.html': 'Equipo', 'peticiones.html': 'Equipo', 'obra-aprobar.html': '', 'seguridad.html': ''}  # módulo que sale marcado
indice = (raiz / 'index.html').read_text()
cabeza = [re.search(r'<script>/\* ' + ini + r'.*?</script>', indice, re.S).group(0) for ini in ('Tablets', 'Permisos por módulo')]
franja = re.search(r'<header class="sq-bar">.*?</header>', indice, re.S).group(0).replace(' aria-current="page"', '')
guiones = re.findall(r'<script src="(?:sq-vercomo|campana|mejoras)\.js\?v=[^"]*" defer></script>', indice)
assert len(guiones) == 3, guiones
for nombre, zona in CON_FRANJA.items():
    p = raiz / nombre; t = p.read_text()
    f = franja.replace('>' + zona + '</a>', ' aria-current="page">' + zona + '</a>') if zona else franja
    for marca_, valor in (('franja-cabeza', '\n'.join([LETRA] + cabeza + [bloque])), ('franja', f), ('franja-guiones', '\n'.join(guiones))):
        t, n = re.subn(r'<!--' + marca_ + r'-->.*?<!--/' + marca_ + r'-->', lambda m: '<!--' + marca_ + '-->' + valor + '<!--/' + marca_ + '-->', t, flags=re.S)
        assert n == 1, (nombre, marca_, n)
    p.write_text(t); print('ok', nombre, '(franja)')
