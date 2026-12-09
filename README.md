# WrestFlix

Biblioteca de wrestling: web estática en GitHub Pages, catálogo y streaming en el NAS UGREEN. Sin suscripción adicional al software. El acceso externo depende de la conexión, DNS y disponibilidad del NAS.

## Publicar la web
1. En [Settings → Pages](https://github.com/jaimeespinalpr/Wrestflix/settings/pages), selecciona **Deploy from a branch**, rama **main**, carpeta **/(root)**, y guarda.
2. La dirección prevista es https://jaimeespinalpr.github.io/Wrestflix/ . Comprueba que GitHub indique que la publicación terminó.
3. Mientras `config.js` tenga el endpoint vacío, la interfaz muestra un aviso de conexión pendiente; no contiene videos ficticios.

## Instalación del servidor (agente local con acceso al NAS)
1. Comprueba el NAS, Docker Compose, la ubicación real de los videos autorizados, UID/GID con permiso de lectura, y los puertos ya ocupados. No montes la raíz del NAS ni carpetas privadas. Si los videos están repartidos, prepara una biblioteca dedicada con archivos autorizados.
2. Clona este repositorio en una carpeta de aplicaciones del NAS. Entra a `nas/` y copia `.env.example` a `.env`. Configura las rutas y UID/GID reales. Genera dos secretos distintos con `openssl rand -hex 32` y guárdalos localmente; nunca los pegues en GitHub. Distribuye solo ACCESS_CODE por un canal seguro a los espectadores autorizados. SIGNING_SECRET es exclusivo del servidor.
3. Configura un dominio o DDNS que resuelva a una IP pública alcanzable. Comprueba CGNAT, NAT y disponibilidad de los puertos 80/443. Si ya hay un proxy HTTPS, integra únicamente la ruta/host de WrestFlix con ese proxy en vez de ocupar sus puertos o exponer el panel del NAS. Si hay CGNAT, detén el despliegue externo y selecciona una alternativa de acceso HTTPS adecuada a las condiciones de uso y al ancho de banda; no abras SSH a internet.
4. Revisa permisos y configuración localmente. Desde `nas/`, ejecuta `docker compose up -d --build`. Comprueba el servicio con `docker compose ps` y `curl -fsS https://HOST/health`. No publiques secretos ni logs sensibles.
5. En el repositorio edita solamente `config.js`: `window.WRESTFLIX_API = 'https://HOST';` usando el host HTTPS real. El origen permitido es https://jaimeespinalpr.github.io (sin ruta). La URL del host no es un secreto.
6. Desde una red externa, prueba la página, el acceso con código, el catálogo, inicio de reproducción, búsqueda, categorías, pausa, salto y pantalla completa. Verifica que /api/videos sin token devuelva 401 y que /media/ID sin firma devuelva 401. Prueba HTTP Range (206) con un enlace de reproducción obtenido tras autorización. No compartas enlaces firmados.
7. Verifica recuperación tras reinicio y registra resultados. No des por completada la conexión hasta pasar las pruebas externas.

## Biblioteca
El servidor monta la carpeta de videos **solo lectura**; detecta archivos MP4, M4V, WebM y MOV y clasifica por primera subcarpeta. MP4 H.264/AAC es el formato recomendado; MOV y otros códecs podrían no reproducirse en todos los dispositivos. Las miniaturas manuales JPG, JPEG o PNG con el mismo nombre base conservan prioridad (ej. snap-down.mp4 y snap-down.jpg). Si falta una, el NAS extrae un fotograma cerca del 20% de la duración y lo guarda en un volumen de caché; no altera el video original. No hay transcodificación automática en esta versión.

## Seguridad
GitHub Pages es público; los videos no se alojan en GitHub. La API exige código compartido de al menos 20 caracteres, limita intentos de acceso y emite tokens de sesión de 8 horas y enlaces de reproducción de 2 horas. Los enlaces firmados son credenciales temporales transferibles y no son DRM. Cerrar sesión elimina el token del navegador, no revoca los enlaces ya emitidos. Para revocar todos los tokens, cambia SIGNING_SECRET y recrea el servicio; para retirar acceso futuro, cambia ACCESS_CODE y también rota SIGNING_SECRET. El código compartido es una solución inicial, **no** equivale a cuentas individuales ni al login del Training Planner. Para acceso por usuario, sustituir la autenticación por validación de tokens Firebase/Supabase y autorización del lado servidor antes de ampliar el acceso. Nunca publiques videos de menores o terceros sin autorización. No expongas el panel del NAS, SSH o Docker.
