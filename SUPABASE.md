# Configurar Supabase (cuenta y sincronización)

La app funciona sin esto. Al configurarlo aparece en **Ajustes → Cuenta y sincronización** la opción de iniciar sesión con el correo y un código, y los datos se sincronizan entre la app y la web.

## 1. Crear el proyecto

1. Crea una cuenta en https://supabase.com y luego **New project**.
2. Nombre: `mis-turnos`. Región: **East US (North Virginia)** o **South America (São Paulo)**.
3. Guarda la contraseña de la base de datos en un lugar seguro. La app no la usa, pero te la pueden pedir para administrar el proyecto.

## 2. Crear la tabla y las reglas de seguridad

1. En el menú izquierdo, abre **SQL Editor → New query**.
2. Pega todo el contenido de [`supabase/schema.sql`](supabase/schema.sql) y pulsa **Run**.
3. Debe decir *Success. No rows returned*.

## 3. Que el correo traiga un código (en vez de un enlace)

En **Authentication → Emails** (o **Email Templates**) edita dos plantillas: **Magic Link** y **Confirm signup**.

- **Asunto:** `Tu código de Mis Turnos`
- **Cuerpo:**

```html
<h2>Tu código de acceso</h2>
<p>Escribe este código en Mis Turnos:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p>
<p>Vence en 1 hora. Si no lo pediste, puedes ignorar este correo.</p>
```

Lo importante es `{{ .Token }}`: así el correo trae el código de 6 dígitos que se escribe en la app.

## 4. Pasarme los datos de conexión

En **Project Settings → API Keys** (o **Data API**) copia:

- **Project URL**, del tipo `https://abcdxyz.supabase.co`
- **Publishable key** (`sb_publishable_…`) o, si no aparece, la **anon public key**

Esos dos valores van en [`cloud-config.js`](cloud-config.js). Son públicos por diseño: lo que protege los datos son las reglas de seguridad del paso 2, que hacen que cada cuenta solo pueda leer y escribir su propia fila.

**Nunca compartas la `service_role` / secret key.** Esa sí da acceso total.

## Notas

- **Plan gratuito:** el proyecto se pausa tras 7 días sin uso. Con uso diario no pasa, y si se pausa se reactiva desde el panel. Mientras tanto la app sigue funcionando sin conexión y sincroniza al volver.
- **Correos:** el servicio de correo incluido permite pocos envíos por hora. Para dos personas alcanza; para publicar la app hay que configurar un SMTP propio (por ejemplo Resend) en **Authentication → Emails → SMTP Settings**.
- **Borrar una cuenta:** en la app, *Ajustes → Eliminar mi cuenta y mis datos de la nube*. Usa la función `delete_my_account` del paso 2.

## Inicio de sesión con Google

La app ya tiene el botón **«Continuar con Google»**. Aparece solo cuando Google está activado en Supabase.

### A. Direcciones de regreso (en Supabase)

**Authentication → URL Configuration**

- **Site URL:** `https://sebs101395.github.io/Turnos/`
- **Redirect URLs** → *Add URL*, agrega las dos:
  - `https://sebs101395.github.io/Turnos/`
  - `co.misturnos.app://login`

### B. Credenciales de Google (en Google Cloud)

1. Entra a https://console.cloud.google.com con la cuenta `rastreadorturnoscol@gmail.com`. Crea un proyecto llamado `Mis Turnos`.
2. **Google Auth Platform → Branding** (o *OAuth consent screen*):
   - Nombre de la app: `Mis Turnos`
   - Correo de asistencia: `rastreadorturnoscol@gmail.com`
   - Dominios autorizados: `wgismfkdttrnboqjkmbr.supabase.co` y `sebs101395.github.io`
   - Enlace a la política de privacidad: `https://sebs101395.github.io/Turnos/privacidad.html`
3. **Audience:** *External*. Luego **Publish app** (pasar a producción). Con solo correo y perfil no hace falta verificación de Google. Si lo dejas en *Testing*, solo entran los correos que agregues como testers.
4. **Data Access → Add scopes:** `openid`, `.../auth/userinfo.email` y `.../auth/userinfo.profile`.
5. **Clients → Create client:**
   - Tipo: **Web application**
   - Nombre: `Supabase`
   - **Authorized redirect URIs:** `https://wgismfkdttrnboqjkmbr.supabase.co/auth/v1/callback`
   - Crear, y copiar el **Client ID** y el **Client secret**.

### C. Activar Google en Supabase

**Authentication → Sign In / Providers → Google**: activa *Enable*, pega el **Client ID** y el **Client secret**, y guarda.

No me pases el *Client secret*: va solo en Supabase. Cuando lo actives, el botón aparece solo en la app y en la web.
