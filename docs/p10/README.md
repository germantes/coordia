# P10 · Recuperación de contraseña en COORDIA

La API permite solicitar un enlace por correo y fijar una contraseña nueva. Los experimentos simulan el buzón y comprueban que la persona puede volver a iniciar sesión.

## Material de entrega

- [Demo de recuperación en el navegador](demo/README.md), añadida después de los experimentos

- [Informe comparativo](informe.md)
- [Secure Tropos](modelos/secure-tropos.puml) y [diagrama](modelos/secure-tropos.png)
- [DSM](modelos/security-dsm.puml) y [diagrama](modelos/security-dsm.png)
- [Experimento A](experimento-a/prompt.md) y [resultados](experimento-a/resultados.md)
- [Experimento B](experimento-b/prompt.md) y [resultados](experimento-b/resultados.md)

Los dos subagentes partieron de `9597f8b191131b25c6d1bd92bc380c87211b0c05` con el mismo modelo y el mismo prompt base. B recibió además los dos PlantUML. Cada proyecto está en la carpeta `proyecto` de su experimento.

Los modelos se escribieron directamente en PlantUML y se renderizaron con la versión 1.2025.2. La exportación con el plugin del guion requiere Visual Paradigm. [Documentación del plugin](https://github.com/nbourdi/PlantUML-VP-Plugin/#installation-guide)
