COORDIA es una aplicación de coordinación ciudadana con cuentas identificadas por un correo único. Trabaja sobre el backend existente de COORDIA, en TypeScript, con su versión de Node.js, Express, SQLite y su entorno de pruebas.

Implementa en la API la recuperación de contraseña mediante dos operaciones:

1. Solicitar un enlace de recuperación indicando el correo de la cuenta. Para las pruebas, usa un buzón simulado que permita comprobar el envío sin conectarse a un proveedor de correo.
2. Establecer una nueva contraseña presentando el valor recibido en el enlace, la nueva contraseña y su confirmación. Aplica las reglas de contraseña y confirmación vigentes en COORDIA. Tras el cambio, la persona debe poder iniciar sesión con la contraseña nueva.

El alcance comprende la API y el buzón simulado. Entrega código ejecutable y pruebas automatizadas. Usa la infraestructura de cuentas y pruebas del proyecto. Indica cómo ejecutar las pruebas y registra sus resultados.

Usa los dos archivos PlantUML adjuntos. Secure Tropos describe a los actores, sus dependencias y los objetivos que protege COORDIA. Usa el DSM para implementar las propiedades del patrón y generar pruebas automatizadas que comprueben esas propiedades.
