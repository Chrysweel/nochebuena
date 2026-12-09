# Backlog

## Pendiente

### Conectar Firebase (aparcado de momento)
Pasar de la demo local (datos solo en un navegador) a Firebase, para que los datos se compartan entre dispositivos y los invitados lo vean.
- [ ] Crear el proyecto en Firebase (plan Spark gratuito, sin tarjeta). Los pasos están en el `README.md`.
- [ ] Activar Firestore y pegar las reglas de `firestore.rules`, que ya incluyen `settings`.
- [ ] Activar el acceso con correo y contraseña y crear el usuario organizador.
- [ ] Rellenar `js/config.js` con la configuración de la app web.
- [ ] Añadir `TU_USUARIO.github.io` a los dominios autorizados.
- [ ] Pasar a Firebase los datos del servidor local (SQLite, misma estructura de colecciones).
- [ ] Publicar en GitHub Pages y pasar el enlace a la familia.

### Fase 2: checklist de tareas del organizador
- [ ] Lista de tareas privada del organizador, sin horas, con check de hecho.
- [ ] Tipos: casa (montar mesas, poner la mesa, traer sillas…) y comida (qué cocinar, pinchos…).
- [ ] Asignar cada tarea a un día (Nochebuena, Navidad o ambos) y, opcionalmente, a un responsable.

### Ideas
- [ ] Botón de exportar o importar una copia de seguridad (JSON) de la demo local.
- [ ] Revisar si el paso de + / − de los botes de partidas (5 €) es cómodo o conviene otro.

## Descartado
- Importador de productos en la app. Las cestas de supermercados online se pasan con Claude desde el navegador y se añaden a los datos de la demo en Chrome (app servida en http://localhost:8100).

## Hecho
- [x] Servidor local con Docker y SQLite (`docker compose up -d`), accesible desde el móvil en la misma wifi.
- [x] Comensales con días y mayoría de edad; los menores no pagan.
- [x] Lista de la compra con pendiente / comprado / en casa, unidades, precio por unidad y total ajustable a mano.
- [x] Cuota por adulto y día, bote, partidas con botes + / − y cuadre por día.
- [x] Menú público e ideas de platos privadas.
- [x] Sugerencias con votos.
- [x] Diseño inspirado en Airbnb.
- [x] Demo local con datos iniciales en `datos/*.csv`, que se mantienen al recargar.
