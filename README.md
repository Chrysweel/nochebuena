# Navidad 2026 · comensales, compra y cuentas

Web para móvil donde se apuntan los comensales de Nochebuena y Navidad, la lista de la compra, el presupuesto y lo que tiene que poner cada uno. Los invitados la consultan y dejan sugerencias.

- **Comensal**: elige su nombre y ve el menú publicado, la compra (pendiente y lo que ya hay), su parte del gasto, y puede sugerir y votar.
- **Organizador**: entra con contraseña y gestiona la compra, los grupos de presupuesto, los comensales, el menú (ideas → publicado) y las sugerencias.

Si `js/config.js` no tiene la configuración de Firebase, la web arranca en **modo demo**: los datos se guardan solo en el navegador y la contraseña es `demo`. Sirve para probarla.

## Usarlo en local con Docker (datos guardados)

Levanta la web y una base de datos SQLite local; los datos se guardan en un volumen de Docker y se ven desde cualquier dispositivo de la misma red wifi.

```bash
cp .env.example .env      # y pon tu contraseña de organizador
docker compose up -d --build
```

- En el ordenador: <http://localhost:8080>
- En el móvil, conectado a la misma wifi: `http://IP-DEL-ORDENADOR:8080` (la IP se ve con `hostname -I`).
- Al arrancar con la base de datos vacía, se cargan los CSV de `datos/`.
- Los cambios del código se ven sin reconstruir la imagen, porque las carpetas están montadas.
- Parar: `docker compose down`. Los datos se mantienen. **`docker compose down -v` borra la base de datos.**
- Copia de seguridad: `docker compose cp app:/data/nochebuena.db ./copia.db`

La app detecta sola dónde guardar: en Firebase si `js/config.js` está configurado, en el servidor local si se abre desde Docker, o solo en el navegador (modo demo) si se sirve con `python3 -m http.server`.

## Datos iniciales (`datos/`)

Con la base de datos vacía (Docker), o la primera vez que se abre la demo en un navegador, se cargan estos CSV.

Los datos reales (`datos/comensales.csv`, `productos.csv`…) **no se suben al repositorio** (están en `.gitignore`). El repositorio solo incluye los `*.example.csv` con datos inventados, que se usan si no existe el archivo real. Para empezar con los tuyos:

```bash
for f in datos/*.example.csv; do cp "$f" "${f%.example.csv}.csv"; done   # y edítalos
```

| Archivo | Columnas |
|---|---|
| `comensales.csv` | `nombre,nochebuena,navidad,mayor_18` (`si`/`no`) |
| `partidas.csv` | `partida,presupuesto,nochebuena,navidad` (`presupuesto` es global; rellena `nochebuena`/`navidad` para dividirla) |
| `cuota.csv` | `nochebuena,navidad` (€ por adulto y día) |
| `productos.csv` | `producto,formato,unidades,precio_unidad,total,partida,dia,estado` (`total` solo si hay oferta) |

Después, lo que se cambia en la web se guarda (en el servidor con Docker, o en el navegador en modo demo) y **no se pierde al recargar**. Para volver a cargar los CSV hay que pulsar «Borrar datos y recargar desde los CSV» en la pantalla de inicio. Los campos no pueden contener comas.

## Probar en local

```bash
python3 -m http.server 8000
# abrir http://localhost:8000
```

## 1. Firebase (gratis, sin tarjeta)

1. Entra en <https://console.firebase.google.com> → **Crear proyecto** (puedes desactivar Analytics). Se queda en el plan **Spark**, que es gratuito; no lo cambies a Blaze.
2. **Firestore Database** → Crear base de datos → modo producción → región `europe-west1` (o la que quieras).
3. En Firestore → pestaña **Reglas**: pega el contenido de `firestore.rules` y pulsa **Publicar**.
4. **Authentication** → Comenzar → **Correo electrónico/contraseña** → Habilitar.
5. Authentication → **Usuarios** → Agregar usuario:
   - Correo: `organizador@nochebuena.app` (el que figura en `ORGANIZER_EMAIL` dentro de `js/config.js`; no tiene que existir de verdad).
   - Contraseña: la contraseña «chorra» del organizador (mínimo 6 caracteres).
   - Añade otro usuario `comensal@nochebuena.app` (`GUEST_EMAIL` en `js/config.js`) con la contraseña que daréis a los invitados. Sin ella no se puede ver nada.
6. Configuración del proyecto (⚙️) → **Tus apps** → icono web `</>` → registra la app y copia `apiKey`, `authDomain`, `projectId` y `appId` en `js/config.js`.
7. Authentication → Configuración → **Dominios autorizados** → añade `TU_USUARIO.github.io`.

> La `apiKey` de Firebase es pública por diseño. Lo que protege los datos son las reglas: sin la contraseña solo se puede leer, crear sugerencias y votar.

## 2. Publicar en GitHub Pages

```bash
git init && git add . && git commit -m "Christmas planner"
git branch -M main
git remote add origin git@github.com:TU_USUARIO/nochebuena.git
git push -u origin main
```

En el repositorio: **Settings → Pages → Source: Deploy from a branch → main / (root)**. En un minuto estará en `https://TU_USUARIO.github.io/nochebuena/`.

## Cómo funciona el presupuesto

1. **Cuota por día**: el organizador fija cuánto pone cada adulto por día (por ejemplo, 15 € la Nochebuena y 15 € la Navidad). Todos los adultos pagan lo mismo y los menores de 18 no pagan.
2. **Bote**: cuota × adultos que vienen ese día. Quien viene los dos días pone las dos cuotas.
3. **Partidas**: el bote se reparte en partidas (comida, pinchos, bebidas…). Cada partida es **global** (para los dos días) o **dividida por día**. Las globales se reparten entre los días según los adultos que vienen cada día.
4. **Compras**: cada producto comprado se asigna a una partida y a un día. Así se ve lo gastado y lo que queda, tanto por partida como en el bote, y avisa si os pasáis. Lo que ya hay en casa cuenta como 0 €.
5. Se paga al final, cuando se cierren las cuentas.

## Fase 2 (pendiente)

- Checklist de tareas internas del organizador (montar mesas, traer sillas, cocinar…).
