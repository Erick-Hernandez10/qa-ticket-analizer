# Analizador de Tickets QA/QC (MVP)

Repo independiente de `c:\Dashboard`. Backend Node/Express + SQLite, frontend React (Vite). Ver el plan completo de arquitectura y el roadmap por etapas en `docs/PLAN.md` (pendiente de copiar) o pregúntale a Claude por el historial de la conversación.

**Estado actual: Etapa 3 (Versiones e ingesta) en marcha.** Login con GitHub, roles, filtro por programa en el backend, y ahora: registrar versiones (con validación opcional de la rama en GitHub), webhook de Jira + polling con deduplicación por `jira_key`, y la pantalla de Versiones con botón "Sincronizar ahora". Las pantallas de Tickets/Pull Requests/Configuración llegan en las siguientes etapas.

### Probar la ingesta sin tener Jira/GitHub configurados todavía

- `POST /api/programs/:programId/versions` registra una versión aunque falten `GITHUB_PAT`/Jira -- solo avisa si no pudo validar la rama.
- El webhook de Jira (`POST /webhooks/jira?secret=...`) funciona sin `JIRA_BASE_URL` -- solo necesita `JIRA_WEBHOOK_SHARED_SECRET` para validar la llamada; simula el payload real de Jira (`{ issue: { key, fields: {...} } }`).
- "Sincronizar ahora" y el polling automático sí necesitan `JIRA_BASE_URL`/`JIRA_SERVICE_ACCOUNT_EMAIL`/`JIRA_API_TOKEN` reales, porque consultan la API de búsqueda de Jira con el JQL de la versión.
- `npm run test --workspace=backend` corre las pruebas de deduplicación (webhook + polling sobre el mismo ticket nunca duplica fila).

## Setup local

1. `npm install` (en la raíz -- instala ambos workspaces).
2. Copia `.env.example` a `.env` y llena al menos:
   - `SESSION_SECRET` (cualquier string largo random).
   - `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` / `GITHUB_ORG` -- crea una OAuth App nueva en GitHub (Settings → Developer settings → OAuth Apps → New OAuth App), con **Authorization callback URL** = `http://localhost:3001/auth/callback` (o tu dominio de ngrok + `/auth/callback` cuando expongas la app).
3. `npm run migrate` -- crea `backend/data/app.sqlite` y aplica el esquema.
4. `npm run seed` -- carga los 3 programas (AAF/STVCL/AOSPCL) y la matriz de permisos por defecto. Ajusta después el `github_repo`/`jira_project_key` real de cada uno directo en la tabla `programs`.
5. `npm run dev` -- levanta Vite (`:5173`, con recarga en caliente) y el backend (`:3001`) en paralelo. Abre `http://localhost:5173`.
6. El primer usuario que inicie sesión con GitHub se vuelve **admin** automáticamente. Para dar de alta a alguien más (mientras no exista la pantalla de Configuración), usa la API ya disponible:
   ```
   POST /api/users
   { "githubLogin": "usuario-de-github", "role": "tech_lead", "programIds": [1, 2] }
   ```

## Exponer con ngrok (para webhooks de Jira o que alguien más pruebe)

```
ngrok config add-authtoken <tu token>
# reserva un dominio estático gratuito en el dashboard de ngrok
npm run build && npm start        # un solo proceso, puerto 3001
ngrok http --domain=<tu-dominio>.ngrok-free.app 3001
```

Registra ese dominio (nunca localhost) en: la OAuth App de GitHub (callback) y, más adelante, el webhook de Jira Automation. Actualiza `APP_BASE_URL` y `GITHUB_CALLBACK_URL` en `.env` al dominio de ngrok mientras esté expuesto así, y reinicia el proceso.

## Decisiones ya tomadas (ver plan completo para el detalle)

- SQLite en vez de Postgres -- un solo archivo, sin servidor/Docker aparte.
- Un Personal Access Token fine-grained (contents + pull_requests) en vez de una GitHub App completa.
- Polling del estado de CI en vez de un webhook de GitHub -- el webhook de Jira sí se mantiene.
