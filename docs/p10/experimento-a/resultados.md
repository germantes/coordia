# Experimento A

## API y buzón

| Operación | Cuerpo JSON | Resultado |
| --- | --- | --- |
| `POST /api/auth/forgot-password` | `{ "email": "laura@example.test" }` | `202` con el mismo mensaje para correos registrados y desconocidos. Un correo inválido devuelve `400`. |
| `POST /api/auth/reset-password` | `{ "token": "<valor del enlace>", "password": "<nueva contraseña>", "confirmPassword": "<confirmación>" }` | `204` si cambia la contraseña, `400` si los datos o el enlace son inválidos. |

El buzón simulado se inyecta como tercer argumento de `createServer(store, reports, mailbox)`. La prueba consulta `mailbox.latestFor(email)` y toma el token de `/reset-password#token=…`. El enlace usa `FRONTEND_ORIGIN` o `http://localhost:5173` por defecto. La pantalla de destino y el envío real quedan fuera del alcance de la entrega.

SQLite guarda el resumen SHA-256 del token, con una vigencia de 30 minutos. Al emitir otro enlace se reemplaza el anterior. El cambio guarda la nueva credencial Argon2id, consume el token y revoca las sesiones de la cuenta en una transacción. El inicio de sesión comprueba que el hash verificado siga vigente al crear la sesión. Ambas rutas de recuperación aplican el límite existente de intentos, con diez solicitudes por IP y operación en quince minutos.

Registro y recuperación comparten la comprobación de nueva contraseña y confirmación. Se exigen entre 12 y 128 caracteres Unicode, se rechazan las contraseñas compuestas solo de espacios y la confirmación debe coincidir exactamente. Los espacios se conservan.

## Ejecución y resultados

Ejecutar desde `experimento-a/proyecto`.

```sh
npx --yes -p node@24.7.0 -c 'node --version && node -p process.versions.sqlite && npm ci'
npx --yes -p node@24.7.0 -c 'npm run test --workspace=backend -- tests/password-reset.test.ts'
npx --yes -p node@24.7.0 -c 'npm run lint && npm test && npm run build --workspace=backend && npm run build --workspace=frontend'
git diff --check
```

| Comprobación | Resultado observado |
| --- | --- |
| Backend antes de cambios | 13 archivos, 102 pruebas superadas |
| Recuperación de contraseña | 1 archivo, 6 pruebas superadas |
| Frontend completo | 2 archivos, 9 pruebas superadas |
| Backend completo | 14 archivos, 108 pruebas superadas |
| Lint, compilación de ambos espacios de trabajo y `git diff --check` | Código de salida 0 |

Las pruebas HTTP nuevas usan Express y SQLite en memoria. Verifican la entrega al correo normalizado y la respuesta idéntica para un correo desconocido, el cambio efectivo de credenciales y el rechazo de la anterior, la revocación de la sesión, las reglas y confirmación de contraseña, la caducidad, la sustitución del enlace y un solo cambio ante dos peticiones concurrentes.

La shell abrió con Node 22.14.0 y `npm ci` avisó del requisito `>=24.7.0`. Instalé de nuevo y ejecuté los controles con Node 24.7.0, que incluye SQLite 3.50.4. La suite emitió el aviso experimental de SQLite que ya aparecía en la medición inicial. El manifiesto y el lockfile conservaron sus dependencias.

El agente implementó y ejecutó las pruebas sin intervención manual. La primera ejecución de las pruebas nuevas pasó. No hubo regeneraciones ni ajustes en respuesta a fallos después de esa ejecución. El ajuste de entorno fue seleccionar Node 24.7.0 para la línea base y la verificación final.

## Versiones y fuentes

- Express 4.22.3 y declaraciones de Express 4.17.25, fijadas en `package-lock.json`. Implementación instalada en `node_modules/express/lib/router/index.js` y `node_modules/express/lib/response.js`.
- Vitest 5.1.0 y TypeScript 5.9.3, fijados en el mismo lockfile. Entradas locales `backend/node_modules/vitest/dist/index.js`, `chunks/run.CjdgFZiW.js` y `chunks/spy.DDMXghXv.js` para las APIs de pruebas.
- Node 24.7.0. Fuentes JavaScript incluidas en el binario de esa versión para `internal/crypto/random`, `internal/crypto/hash`, `internal/url`, `http`, `net` y `internal/deps/undici/undici`. Declaraciones de Node 20.19.43 fijadas para el backend en `backend/node_modules/@types/node`.
- SQLite 3.50.4. En el tag `v24.7.0` de Node, `deps/sqlite/sqlite3.h:149` declara la versión y `src/node_sqlite.cc:1067`, `:1089`, `:2116` y `:2177` implementan `prepare`, `exec`, `get` y `run`. El clon temporal se usó para lectura y se eliminó.
- Validación, Argon2id, límites y SQLite reutilizan el código del backend en `backend/src/validation/auth.ts`, `backend/src/auth/password.ts`, `backend/src/auth/store.ts` y `backend/src/database.ts`.
