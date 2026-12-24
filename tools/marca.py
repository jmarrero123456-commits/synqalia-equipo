"""Nombre y logotipo de la aplicación: ÚNICO sitio donde se cambian.
  1. NOMBRE: el nombre que se ve. El que hubiera antes se añade a ANTERIORES.
  2. icons/logo.svg: el archivo original del logotipo (no se redibuja).
  3. python3 tools/marca.py   → cambia los textos que se ven, el manifest y el logotipo de todas las páginas.
Para volver atrás: deshacer el cambio en git, o poner el nombre y el archivo anteriores y ejecutarlo otra vez.
Después hay que subir el ?v= de los archivos cambiados y CACHE en sw.js, como siempre.

No toca: comentarios, dominios, claves internas («synqalia» en minúscula), supabase/, servidor/ ni lo que hay en APARTE y FIJOS."""
import re, pathlib, sys
NOMBRE = 'Silaquia'
ANTERIORES = ['Synqalia']
raiz = pathlib.Path(__file__).resolve().parent.parent

# Páginas que siguen con el nombre anterior hasta que cambien a la vez los correos, los certificados de firma
# y las fichas de la app en Microsoft y Google (Jaime decide cuándo)
APARTE = ('firmar.html', 'comprobar.html', 'condiciones.html', 'privacidad.html', 'aprobacion.html')
# Textos que deben decir el nombre anterior aunque la pantalla cambie
FIJOS = [
    '/miembro|Synqalia/i',                       # reconoce los errores que escribe el servidor
    "'General', 'Synqalia', 'Zottelo'",          # sección ya creada en las libretas
    'proyectos de software Synqalia',
    "issuer: 'Synqalia'", 'borra Synqalia de la aplicación', 'escribe el de Synqalia',  # así sale en la app de códigos del móvil
    'aceptes el acceso de Synqalia', 'dar permiso a Synqalia',  # así sale en la pantalla de Microsoft y de Google
    'Ya puedes entrar en Synqalia', 'Te he dado acceso a Synqalia', 'Entrar en Synqalia</span>',  # muestra del correo de acceso (accesos.js)
]

def logo():
    """(nombre completo, solo la «q») sacados del archivo original, listos para ir dentro de la página"""
    t = (raiz / 'icons/logo.svg').read_text()
    caja = re.search(r'viewBox="([^"]+)"', t).group(1)
    _, _, an, al = map(float, caja.split())
    dentro = re.search(r'<svg[^>]*>(.*)</svg>', t, re.S).group(1)
    dentro = re.sub(r'<title>.*?</title>|<metadata>.*?</metadata>', '', dentro, flags=re.S).strip()
    completo = f'<svg class="nombre" width="{an / al * 30:.0f}" height="30" viewBox="{caja}" aria-hidden="true">{dentro}</svg>'
    q = ('<svg class="mark" width="32" height="32" viewBox="0 0 48 48" aria-hidden="true"><circle cx="21" cy="20" r="9.5" fill="none" stroke="currentColor" stroke-width="6"/>'
         '<path d="M30.5 20v16" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round"/><circle class="mark-dot" cx="30.5" cy="44" r="3.6"/></svg>')
    return completo, q

COMENTARIO = re.compile(r'(?m)^[ \t]*//[^\n]*|(?<=[;,{}) ])// [^\n]*|(?:^|(?<=[\s;{}>)]))/\*.*?\*/|<!--(?!/?(?:logo|franja)).*?-->', re.S)
def textos(t):
    guardado = []
    def aparta(m): guardado.append(m.group(0)); return f'\0{len(guardado) - 1}\0'
    t = COMENTARIO.sub(aparta, t)
    for f in FIJOS: t = re.sub(re.escape(f), aparta, t)
    for a in ANTERIORES:
        t = re.sub(r'\b' + a + r'\b', NOMBRE, t)
    while '\0' in t: t = re.sub(r'\0(\d+)\0', lambda m: guardado[int(m.group(1))], t)
    return t

if __name__ == '__main__':
    for p in sorted([*raiz.glob('*.html'), *raiz.glob('*.js'), raiz / 'manifest.webmanifest']):
        if p.name in APARTE: continue
        t = p.read_text(); n = textos(t)
        if n != t: p.write_text(n); print('nombre', p.name)
    import runpy
    sys.path.insert(0, str(raiz / 'tools')); runpy.run_path(str(raiz / 'tools/barra.py'))
