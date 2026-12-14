# P10 · Recuperación de contraseña en COORDIA

La API solicita un enlace por correo y permite fijar una contraseña nueva. Los dos ensayos usaron un buzón simulado, Node 24.7.0, el mismo commit y el mismo modelo de IA. Cada subagente trabajó en una copia independiente. A recibió los requisitos comunes. B recibió también los modelos, redactados directamente en PlantUML ante la falta de Visual Paradigm.

[Secure Tropos](modelos/secure-tropos.puml) · [Diagrama](modelos/secure-tropos.png) · [DSM](modelos/security-dsm.puml) · [Diagrama](modelos/security-dsm.png)

| Aspecto | A · Solo texto | B · Con modelos |
|---|---|---|
| Flujo completo | Solicitud, cambio y nuevo inicio de sesión | Solicitud, cambio y nuevo inicio de sesión |
| P1. Cuenta vinculada | Prueba el cambio en la cuenta titular | Comprueba también que otra cuenta conserva su contraseña |
| P2. Custodia | Token aleatorio y SHA-256 en SQLite | Mismo enfoque, con una prueba que inspecciona SQLite |
| P3. Caducidad y consumo | 30 min fijos. Prueba caducidad, reutilización y concurrencia | 15 min configurables. Prueba también el límite exacto y la reversión ante un fallo |
| P4. Privacidad | Comprueba el estado, el mensaje genérico y el destino del envío | Comprueba lo mismo y busca explícitamente el token en el cuerpo |
| Comprobaciones fuera del DSM | Revocación de sesiones y sustitución del enlace anterior | Aceptación de una contraseña de 128 caracteres Unicode |
| Pruebas de recuperación | 6 de 6 | 8 de 8 |
| Suite completa | 108 backend y 9 frontend | 110 backend y 9 frontend |
| Correcciones manuales | 0 | 0 |

[Prompt A](experimento-a/prompt.md) · [Evidencia A](experimento-a/resultados.md) · [Prompt B](experimento-b/prompt.md) · [Evidencia B](experimento-b/resultados.md)

## Respuestas

1. **Contexto.** B hizo configurable la caducidad y cubrió más casos del patrón.
2. **DSM.** A ya implementaba la mayoría de las propiedades. B parametrizó la vigencia.
3. **Pruebas.** B añadió la inspección del almacenamiento y la comprobación de que el token sigue disponible si falla el cambio.
4. **Secure Tropos.** Ambos trataron el acceso a cuentas ajenas y la exposición de correos registrados. El ensayo incorpora ambos modelos juntos, por lo que no permite aislar el efecto de Secure Tropos.
5. **Calidad.** B verifica mejor el DSM. A cubre también la revocación de sesiones. No hubo correcciones manuales.
6. **Límites.** B trasladó las cuatro propiedades a sus pruebas. Estas no miden diferencias de tiempo ni verifican la entrega de correo real.
7. **Valoración.** Los modelos ayudaron a convertir propiedades concretas en pruebas. Un ensayo por condición es insuficiente para generalizar.
