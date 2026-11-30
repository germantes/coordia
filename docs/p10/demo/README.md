# Demo de recuperación en el navegador

La demo usa el backend del experimento B y añade el flujo al frontend. Desde `demo/proyecto`, con Node 24.7.0, instala las dependencias con `npm ci`.

Abre dos terminales en esa carpeta y ejecuta un comando en cada una.

```sh
npm run dev:recovery --workspace=backend
```

```sh
npm run dev --workspace=frontend -- --host localhost --strictPort
```

1. Abre [COORDIA](http://localhost:5173) y crea una cuenta de prueba.
2. Pulsa **¿Olvidaste tu contraseña?** e introduce el correo de esa cuenta.
3. Copia el enlace de **[Buzón local]** en la terminal del backend y ábrelo.
4. Elige una contraseña nueva y vuelve a iniciar sesión.

El buzón de demo imprime el enlace en la terminal local. Usa cuentas de prueba. El enlace dura 15 minutos de forma predeterminada. El frontend y el buzón de demo quedan fuera de los resultados comparativos de A y B.
