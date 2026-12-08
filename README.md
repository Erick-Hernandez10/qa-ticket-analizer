# Analizador de Tickets QA/QC (MVP)

Repo independiente de `c:\Dashboard`. Backend Node/Express + SQLite, frontend React (Vite). Ver el plan completo de arquitectura y el roadmap por etapas en `docs/PLAN.md` (pendiente de copiar) o pregúntale a Claude por el historial de la conversación.

**Estado actual: Etapa 6 (Fusión y Configuración) en marcha.** Todo lo anterior, y ahora: fusionar/separar versiones, y una pantalla de Configuración con lo que ya tiene función real: Usuarios y permisos, Programas (repo/Jira/carpetas bloqueadas), Auditoría. **Nota:** el documento original pedía 8 pestañas de Configuración; no tengo ese detalle completo a la mano en esta sesión, así que solo construí las que ya tienen una función concreta detrás -- revisa el documento original y dime qué falta si hay más pestañas previstas (ej. notificaciones, límites de IA editables desde la UI, etc.).

### Fusión de versiones

- "Fusionar" (pestaña Versiones) solo le asigna un `group_id` a las versiones elegidas -- nunca mueve ni copia tickets. Por eso "Separar" es 100% reversible: cada versión vuelve a verse exactamente como antes, sin reconstruir nada.
- La vista fusionada (pestaña Tickets, selector "Grupo: ...") es una unión de los tickets de las versiones del grupo; como `jira_key` es único en toda la base, un ticket nunca puede aparecer duplicado ni cruzado -- cada uno se ve una sola vez, con su versión de origen anotada.

### PR en draft: cómo funciona y sus guardas

- "Generar fix" le pasa a la IA (Claude Sonnet 5.5) el contenido actual de las rutas que tú escribas -- no explora el repo solo, porque descubrir el archivo correcto en un repo desconocido queda fuera de alcance del MVP.
- La IA solo puede proponer cambios sobre esas mismas rutas (nunca inventa una ruta nueva) -- validado en `ai.service.parseFixResult`.
- Antes de crear la rama o cualquier commit, se revisa `programs.blocked_paths` (JSON array, columna agregada en la migración `0003`, vacía por defecto) -- si el fix toca una carpeta bloqueada, no se toca el repo en absoluto. Ajusta esa columna directo en la tabla `programs` por ahora (la pantalla de Configuración para editarla llega en la Etapa 6).
- El PR siempre se abre en **draft** contra la rama de la versión (nunca se mergea desde esta app -- esa acción no existe en el código).
- "Actualizar CI" es un botón manual (no un worker en segundo plano) que lee el estado combinado de GitHub Checks.

### IA: costo real y presupuesto

- `ANTHROPIC_API_KEY`/`AI_API_KEY` es un API key de `console.anthropic.com` (créditos prepagados o pay-as-you-go) -- **no** sale de tu suscripción de claude.ai/Claude Code, son dos cosas separadas sin importar si esto corre local o en un servidor.
- Modelo por defecto: `claude-haiku-5-5` ($0.10 / $0.50 por millón de tokens de entrada/salida) -- clasificar un ticket cuesta fracciones de centavo.
- `AI_MONTHLY_BUDGET_USD` es un tope blando: antes de cada clasificación se suma el `cost_usd` de los `analyses` del mes (columna agregada en la migración `0002`) y si ya se alcanzó el tope, se bloquea con un mensaje claro en vez de seguir gastando.
- Confianza baja (`CONFIDENCE_THRESHOLD_DEFAULT`, default 70%) fuerza la categoría a `needs_review` aunque la IA haya sugerido otra cosa -- la categoría original queda anotada en el texto del análisis.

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
