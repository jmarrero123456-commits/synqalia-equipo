"""Copia sq-bar.css dentro de mi.html, index.html y xima.html (bloque <style id="sq-bar-css">).
La franja de arriba no depende así de ningún archivo aparte: siempre sale bien, aunque la tablet
tenga guardada una copia vieja o fallida. Ejecutar después de cambiar sq-bar.css:  python3 tools/barra.py"""
import re, pathlib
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
    p.write_text(t); print('ok', nombre)
