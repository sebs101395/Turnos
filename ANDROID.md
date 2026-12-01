# App Android (APK)

La app Android usa el mismo código de la web, empaquetado con [Capacitor](https://capacitorjs.com).
`native/entry.js` agrega lo que solo puede hacer una app nativa:

- **Recordatorios de turno**: notificaciones locales antes de cada turno (30 min, 1 h, 2 h o 12 h antes), programadas para los próximos 45 días. Se reprograman solas cada vez que cambian los turnos y sobreviven a un reinicio del teléfono.
- **Compartir archivos**: el .ics, el .csv y la copia de seguridad se abren con el menú "Compartir" de Android (Drive, WhatsApp, Google Calendar, Archivos…).
- **Copia de seguridad nativa**: los datos se guardan también en SharedPreferences, que entra en la copia automática de Android.
- **Botón atrás**: cierra la hoja del día, sale del modo pincel o vuelve al calendario antes de salir de la app.

## Herramientas (ya instaladas en este equipo)

Están en `C:\Users\Soporte Inteccon\AndroidDev\tools` y no necesitan permisos de administrador:

- Node.js 26
- Microsoft OpenJDK 21
- Android SDK (platforms 36/37, build-tools)

Para cargarlas en una terminal Git Bash:

```bash
source "/c/Users/Soporte Inteccon/AndroidDev/env.sh"
```

## Compilar el APK

```bash
source "/c/Users/Soporte Inteccon/AndroidDev/env.sh"
npm run build:web          # arma www/ con la app y native.js
npx cap sync android       # copia www/ y los plugins al proyecto Android
cd android && ./gradlew assembleRelease
```

El APK firmado queda en `android/app/build/outputs/apk/release/app-release.apk`.

Antes de cada versión nueva, sube `versionCode` (+1) y `versionName` en `android/app/build.gradle`. Así Android la instala encima de la anterior sin perder los datos.

## Publicar una versión nueva

1. Sube `versionCode` y `versionName` en `android/app/build.gradle`.
2. Compila: `bash scripts/apk.sh`
3. Publica: `python scripts/release.py 1.1 "Qué cambió"`

Esto crea la release `v1.1` en GitHub con el archivo `MisTurnos.apk`. El enlace fijo siempre descarga la última versión:
https://github.com/sebs101395/Turnos/releases/latest/download/MisTurnos.apk

## Firma: importante

El APK se firma con la clave `C:\Users\Soporte Inteccon\AndroidDev\keys\misturnos-release.jks`. Las contraseñas están en `android/keystore.properties`, y hay una copia en la misma carpeta `keys`. **Ninguno de los dos archivos se sube a git.**

**Haz una copia de esa carpeta `keys` en un lugar seguro** (Drive, USB). Si se pierde, las actualizaciones no se podrán instalar encima: habría que desinstalar la app y se perderían los datos que no estén exportados.

## Instalar en el celular (sideload)

1. Pasa `app-release.apk` al celular (Drive, WhatsApp a ti mismo, cable USB).
2. Ábrelo desde el celular. Android pedirá permitir "instalar apps desconocidas" para la app desde la que lo abres (Drive, Archivos…).
3. Al abrir Mis Turnos por primera vez: **Ajustes → Recordatorios → Avisarme antes de cada turno**, y acepta el permiso de notificaciones.

Los datos de la app Android son independientes de los de la versión web. Para pasarlos: en la web, **Ajustes → Exportar copia**; en la app, **Ajustes → Importar copia**.
