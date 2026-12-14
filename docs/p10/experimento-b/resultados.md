# Experimento B. Recuperación de contraseña con Secure Tropos y DSM

## Uso de la API

| Operación | Cuerpo JSON | Resultado |
| --- | --- | --- |
| `POST /api/auth/password-reset/request` | `email` | `202` con el mismo mensaje para cualquier correo válido, tenga cuenta o no. Un correo con formato inválido devuelve `400`. |
| `POST /api/auth/password-reset/confirm` | `token`, `password`, `confirmPassword` | `204` si guarda la contraseña. Un enlace inválido, caducado o consumido devuelve `400`. |

Las dos operaciones reutilizan el limitador de autenticación por IP y devuelven `429` si se agota su cuota. El buzón simulado vive en memoria y se consulta desde las pruebas mediante `receivedBy(email)`. El valor que se confirma es el fragmento del enlace del buzón. El enlace usa `PASSWORD_RESET_ORIGIN`, o `FRONTEND_ORIGIN` como origen alternativo, con `http://localhost:5173` por defecto. La entrega comprende la API y el buzón simulado.

La vigencia predeterminada es de 15 minutos. Configúrala en milisegundos con `PASSWORD_RESET_TTL_MS`, que admite enteros positivos. Las pruebas inyectan una vigencia de 1000 ms y un reloj controlado. Tras guardar la contraseña, la transacción invalida todos los enlaces pendientes de esa cuenta.

## Evidencia de los modelos

Secure Tropos sitúa la autorización del cambio y la privacidad de la cuenta en la API de COORDIA. La API consulta la cuenta por correo normalizado y envía el enlace al correo almacenado. En la confirmación, SQLite obtiene la cuenta del registro de recuperación. El correo que se incluye como campo adicional en la petición de prueba no interviene en esa elección.

| Propiedad y prueba del DSM | Evidencia automatizada |
| --- | --- |
| P1 y T1. Vinculación | El enlace permite iniciar sesión al titular con la contraseña nueva exacta. La anterior recibe `401`. La segunda cuenta conserva su contraseña, incluso si su correo se incluye en la confirmación. |
| P2 y T2. Custodia | Una conexión independiente consulta SQLite y comprueba que el registro contiene el SHA-256 del valor recibido, el ID de la cuenta y la caducidad. |
| P3 y T3. Caducidad y consumo | La confirmación se admite 1 ms antes del vencimiento y se rechaza en el instante de vencimiento. También se rechazan la reutilización y los enlaces pendientes de la misma cuenta después del cambio. Dos confirmaciones HTTP concurrentes con el mismo token y distintas contraseñas producen un `204` y un `400`. Solo la contraseña de la respuesta exitosa sirve para iniciar sesión. |
| P3 y T3. Reversión | Un trigger de SQLite fuerza un error al actualizar la contraseña después de eliminar el token dentro de la transacción. La API devuelve `503`, la contraseña y el registro conservan sus valores previos, y el mismo enlace funciona al retirar el trigger. |
| P4 y T4. Privacidad | La prueba compara el estado y el cuerpo HTTP completo de ambas solicitudes. El buzón registrado contiene un enlace y los otros buzones están vacíos. El cuerpo público carece del token. |

La prueba de validación cubre una contraseña de menos de 12 caracteres, una de más de 128, una formada solo por espacios y una confirmación distinta. Tras esos rechazos, el mismo token permite guardar una contraseña válida de 128 caracteres Unicode.

La revisión de P2 comprobó que `randomBytes(32)` llega a `ncrypto::CSPRNG` y que Node 24.7.0 usa `RAND_bytes_ex` con OpenSSL 3. La prueba verifica el almacenamiento y deja la calidad del generador a la revisión del código fuente. La confirmación vuelve a verificar la vigencia dentro de `BEGIN IMMEDIATE` después de calcular el hash Argon2id. [Fuente de `randomBytes`](https://github.com/nodejs/node/blob/v24.7.0/lib/internal/crypto/random.js#L98) · [CSPRNG de Node](https://github.com/nodejs/node/blob/v24.7.0/deps/ncrypto/ncrypto.cc#L513)

## Ejecución

Desde `proyecto`, usa Node.js 24.7.0 y npm 10.9.2. Si el Node del sistema es anterior, el comando con `npx` usa la versión del experimento.

```sh
npx --yes -p node@24.7.0 -c 'node --version && npm --version && npm ci --include-workspace-root && npm run lint && npm test && npm run build --workspace=frontend && npm run build --workspace=backend'
npx --yes -p node@24.7.0 -c 'npm run test --workspace=backend -- tests/password-recovery.test.ts'
```

| Ejecución | Resultado observado |
| --- | --- |
| Backend antes de implementar | 102 pruebas en 13 archivos, todas correctas. |
| Pruebas nuevas | 8 pruebas en 1 archivo, todas correctas. |
| Suite completa | 110 pruebas de backend en 14 archivos y 9 de frontend en 2 archivos, todas correctas. |
| Comprobación de tipos y compilaciones | `npm run lint` y ambas compilaciones finalizaron correctamente. |

La instalación inicial con el Node 22.14.0 del sistema emitió una advertencia de versión. Se usó Node 24.7.0 para la línea base, las pruebas y la ejecución integral. La ejecución integral mostró el aviso experimental de `node:sqlite` y el aviso de obsolescencia de ESLint 8.57.1.

## Fuentes y ajustes

- Express 4.22.3, Vitest 5.1.0 y TypeScript 5.9.3 constan en `proyecto/package-lock.json`. Se consultaron las fuentes instaladas de Express en `node_modules/express/lib/router/index.js` y `lib/response.js`, y de Vitest en `backend/node_modules/vitest/dist/chunks`. Se ejecutó el compilador TypeScript instalado por el lockfile.
- Node.js 24.7.0 incorpora SQLite 3.50.4 y OpenSSL 3.5.2, según `process.versions`. Se consultó el JavaScript que distribuye Node para criptografía y URL, y el clon de solo lectura del tag `v24.7.0` en el commit `d795edb56765d4ec743bcda5a0c1452bed74de0c`. El código SQLite del clon confirmó el inicio de una transacción de escritura y la API `StatementSync.run` confirmó el valor de `changes`. [Transacciones de SQLite](https://github.com/nodejs/node/blob/v24.7.0/deps/sqlite/sqlite3.c#L128223) · [Implementación de StatementSync.run](https://github.com/nodejs/node/blob/v24.7.0/src/node_sqlite.cc#L2177)
- La infraestructura reutilizada está en `backend/src/auth/store.ts`, `backend/src/auth/password.ts` y `backend/src/validation/auth.ts`. Las ocho pruebas nuevas están en `backend/tests/password-recovery.test.ts`.
- Tras la primera ejecución de las ocho pruebas, el agente ajustó la inyección del buzón y del reloj para que ambos usaran el mismo almacén que la API, activó explícitamente las claves foráneas y precisó la validación del token. También amplió T1 con un campo de correo adicional y T3 con un segundo enlace pendiente. La ejecución integral posterior incluyó esos cambios. No hubo intervención manual del usuario ni regeneración del proyecto.
