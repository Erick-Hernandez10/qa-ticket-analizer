# Analizador de Tickets QA/QC (MVP)

Repo independiente de `c:\Dashboard`. Backend Node/Express + SQLite, frontend React (Vite). Automatiza la detección, clasificación con IA y resolución (documentación o PR en draft) de tickets QA/QC de Jira, por versión/rama, con aprobación manual en cada publicación.

**Estado: Etapas 1-6 completas** (base y acceso, versiones e ingesta, clasificación con IA, PR en draft, fusión y configuración). Pendiente: Etapa 7 formal de pruebas de extremo a extremo con credenciales reales -- las pruebas unitarias de las reglas de negocio clave ya existen y pasan (`npm run test --workspace=backend`, 32 pruebas: permisos, deduplicación, umbral de confianza, fusión/separación, carpetas bloqueadas).

## Setup local (de cero)

1. `npm install` en la raíz del repo (instala `backend/` y `frontend/` con un solo comando, son workspaces de npm).
2. `cp .env.example .env` y llena **al menos** `SESSION_SECRET` (cualquier string largo random) -- con solo eso el servidor arranca y el login/filtro por programa funciona.
3. `npm run migrate` -- crea `backend/data/app.sqlite` y aplica las 3 migraciones (esquema inicial, columnas de costo de IA, carpetas bloqueadas).
4. `npm run seed` -- carga los programas AAF/STVCL/AOSPCL (con `github_repo`/`jira_project_key` de ejemplo) y la matriz de permisos por defecto.
5. `npm run dev` -- levanta Vite (`:5173`, recarga en caliente) + el backend (`:3001`) en paralelo. Abre `http://localhost:5173`.
6. El primer usuario que inicia sesión con GitHub se vuelve **admin** automáticamente. Para dar de alta a alguien más, usa la pestaña **Configuración → Usuarios y permisos** (ya no hace falta la API a mano).

El resto de las secciones de abajo son opcionales -- cada integración se apaga sola (con un aviso en consola) si no la configuras, así que puedes probar login + versiones + fusión sin tocarlas.

## Configurar GitHub (login + fixes/PRs)

**Login (OAuth App):**
1. En GitHub: Settings → Developer settings → OAuth Apps → New OAuth App.
2. **Authorization callback URL** = `http://localhost:3001/auth/callback` (o tu dominio de ngrok + `/auth/callback` si ya expusiste la app -- ver más abajo).
3. Copia el Client ID y genera un Client Secret; ponlos en `.env` como `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`.
4. `GITHUB_ORG` (opcional): si lo llenas, solo los miembros de esa organización de GitHub pueden iniciar sesión. Vacío = sin restricción (útil para la primera prueba).

**Fixes y Pull Requests (Personal Access Token):**
1. GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.
2. Selecciona los repos de los programas (AAF/STVCL/AOSPCL o los que uses).
3. Permisos: **Contents: Read and write**, **Pull requests: Read and write**.
4. Pon el token en `.env` como `GITHUB_PAT`.
5. Ajusta el `github_repo` real de cada programa en **Configuración → Programas** (formato `organización/repo`).

## Configurar Jira (ingesta de tickets)

**Cuenta de servicio:**
1. Jira → perfil → Administración de cuenta → Seguridad → Crear y gestionar tokens de API → Crear token de API.
2. En `.env`: `JIRA_BASE_URL=https://tuempresa.atlassian.net`, `JIRA_SERVICE_ACCOUNT_EMAIL=<email de esa cuenta>`, `JIRA_API_TOKEN=<el token>`.
3. En **Configuración → Programas**, ajusta el `jira_project_key` real de cada programa.
4. Al registrar una versión (pestaña Versiones), el JQL se autogenera como `project = <KEY> AND fixVersion = "<fix version>" AND issuetype in (QA, QC)` -- edítalo si tu proyecto usa otros nombres de tipo de issue.

**Webhook (detección en <1 min, opcional -- sin él, el polling cada `POLLING_INTERVAL_MINUTES` sigue funcionando):**
1. Pon cualquier string random en `.env` como `JIRA_WEBHOOK_SHARED_SECRET`.
2. En Jira: Configuración del proyecto → Automatización → Crear regla → Disparador "Cuando se crea/actualiza un issue" → Acción "Enviar solicitud web".
3. URL: `<tu APP_BASE_URL o dominio de ngrok>/webhooks/jira?secret=<el mismo secreto de arriba>`. Método POST, cuerpo: el issue completo (JSON).

## Configurar la IA (clasificación y fixes)

1. Crea/usa una cuenta en [console.anthropic.com](https://console.anthropic.com) y genera un API key ahí. **Importante:** esto es un gasto por token (pay-as-you-go o créditos prepagados), **separado** de cualquier suscripción de claude.ai/Claude Code -- no comparten cuota, sin importar si esta app corre local o en un servidor.
2. Ponlo en `.env` como `AI_API_KEY`.
3. Modelos por defecto (no hace falta tocarlos): `claude-haiku-5-5` para clasificar ($0.10/$0.50 por millón de tokens -- fracciones de centavo por ticket), `claude-sonnet-5-5` para proponer fixes de código.
4. `AI_MONTHLY_BUDGET_USD` (opcional): tope blando en dólares -- al llegar ahí, se bloquean nuevas llamadas con un mensaje claro hasta el siguiente mes o hasta que subas el número.
5. `CONFIDENCE_THRESHOLD_DEFAULT` (default 70): si la IA clasifica con menos confianza que esto, el ticket queda como "Requiere revisión" en vez de confiar en la categoría sugerida.

## Exponer con ngrok (para probar el webhook de Jira o que alguien más abra la app)

```
ngrok config add-authtoken <tu token>
# reserva un dominio estático gratuito en el dashboard de ngrok
npm run build && npm start        # un solo proceso, puerto 3001 (API + frontend compilado)
ngrok http --domain=<tu-dominio>.ngrok-free.app 3001
```

Actualiza `APP_BASE_URL` y `GITHUB_CALLBACK_URL` en `.env` a ese dominio (nunca localhost) mientras esté expuesto así, y reinicia el proceso. Registra el mismo dominio en la OAuth App de GitHub (callback) y en la regla de Automatización de Jira (webhook).

## Referencia de variables de entorno

| Variable | Obligatoria | Qué pasa si falta |
|---|---|---|
| `SESSION_SECRET` | Sí | El servidor no arranca. |
| `PORT`, `APP_BASE_URL`, `DB_PATH` | No (tienen default) | Usa `3001`, `http://localhost:3001`, `./data/app.sqlite`. |
| `GITHUB_CLIENT_ID`/`SECRET`/`CALLBACK_URL` | No | Login con GitHub no funciona hasta llenarlas. |
| `GITHUB_ORG` | No | Sin restricción de organización. |
| `GITHUB_PAT` | No | No se puede validar ramas ni generar fixes/PRs. |
| `JIRA_BASE_URL`/`SERVICE_ACCOUNT_EMAIL`/`API_TOKEN` | No | Sincronizar/polling de tickets no funciona (el webhook con secreto sí, si llega un payload). |
| `JIRA_WEBHOOK_SHARED_SECRET` | No | El endpoint del webhook responde 503 hasta llenarlo. |
| `AI_API_KEY` | No | Clasificación y fixes con IA no funcionan. |
| `AI_MODEL_CLASSIFICATION`/`AI_MODEL_FIX` | No | Usa `claude-haiku-5-5`/`claude-sonnet-5-5`. |
| `AI_MONTHLY_BUDGET_USD` | No | Sin tope de gasto (solo se registra). |
| `POLLING_INTERVAL_MINUTES` | No | Default 10. |
| `CONFIDENCE_THRESHOLD_DEFAULT` | No | Default 70. |

## Cómo funciona la fusión de versiones

"Fusionar" (pestaña Versiones) solo le asigna un `group_id` a las versiones elegidas -- nunca mueve ni copia tickets. Por eso "Separar" es 100% reversible: cada versión vuelve a verse exactamente como antes. La vista fusionada (pestaña Tickets, selector "Grupo: ...") es una unión de los tickets de las versiones del grupo; como `jira_key` es único en toda la base, un ticket nunca aparece duplicado -- cada uno se ve una sola vez, con su versión de origen anotada.

## Cómo funciona el PR en draft

"Generar fix" le pasa a la IA el contenido actual de las rutas que tú le indiques (no explora el repo solo -- descubrir el archivo correcto en un repo desconocido queda fuera de alcance del MVP). La IA solo puede proponer cambios sobre esas mismas rutas, nunca inventa una ruta nueva. Antes de crear la rama o cualquier commit, se revisa `programs.blocked_paths` (editable en Configuración → Programas) -- si el fix toca una carpeta bloqueada, no se toca el repo en absoluto. Todo esto corre vía la API de contenidos/git de GitHub, **sin clonar el repo localmente** (no necesita disco ni git instalado). El PR siempre se abre en **draft** y nunca se mergea desde esta app -- esa acción no existe en el código.

## Pruebas

```
npm run test --workspace=backend
```

32 pruebas cubriendo las reglas de negocio más sensibles: filtro de permisos por programa, deduplicación de tickets (webhook + polling sobre el mismo issue nunca duplica), umbral de confianza de la IA, fusión/separación de versiones, y el guardia de carpetas bloqueadas antes de tocar GitHub.

## Decisiones ya tomadas (desviaciones del documento original, justificadas por simplicidad)

- SQLite en vez de Postgres -- un solo archivo, sin servidor/Docker aparte.
- Un Personal Access Token fine-grained (contents + pull_requests) en vez de una GitHub App completa.
- Polling del estado de CI en vez de un webhook de GitHub -- el webhook de Jira sí se mantiene.
- PRs y fixes vía la API de contenidos/git de GitHub (sin clonar el repo) -- evita depender de `git` instalado o de espacio en disco.
- La pantalla de Configuración tiene las pestañas que ya tienen función real (Usuarios y permisos, Programas, Auditoría) -- si el documento original definía 8 pestañas distintas, falta confirmar cuáles son las que faltan.
