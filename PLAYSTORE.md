# Publicar Mis Turnos en Google Play

Lista de pasos y textos listos para copiar. Lo marcado con 👤 lo tienes que hacer tú (cuenta, pagos, identidad); lo demás ya está hecho o lo hago yo.

## 0. Antes de empezar

- [x] Política de privacidad publicada: https://sebs101395.github.io/Turnos/privacidad.html
  - 👤 **Obligatorio antes de publicar al público:** agregar a la política **dirección y teléfono** del responsable (Decreto 1377 de 2013, art. 13). No tienen que ser personales: sirve una línea prepago o WhatsApp Business dedicado y una dirección de notificación (apartado 4-72, oficina virtual o coworking). Si se constituye una SAS, usar los datos de la empresa.
  - 👤 **Recomendado:** que un abogado revise la política (Ley 1581 de 2012). Guardas datos de salario de terceros.
- [x] Opción para eliminar la cuenta dentro de la app, más una página web que explica cómo hacerlo: https://sebs101395.github.io/Turnos/privacidad.html#eliminar
- [x] Casilla de autorización de tratamiento de datos antes de crear la cuenta. Se guarda la fecha y la versión aceptada.
- [ ] 👤 Inicio de sesión con Google (opcional pero recomendado): ver [SUPABASE.md](SUPABASE.md#inicio-de-sesión-con-google).
- [ ] 👤 Correo con dominio propio para los códigos de acceso (por ejemplo `no-reply@misturnos.co`, con Resend). Gmail sirve para pruebas, pero limita los envíos diarios.

## 1. Cuenta de desarrollador 👤

1. https://play.google.com/console → crear cuenta **personal** u **organización** (pago único de 25 USD).
2. Verificación de identidad con documento.
3. **Cuentas personales nuevas:** antes de publicar en producción hay que hacer una **prueba cerrada con al menos 12 testers durante 14 días seguidos**. Consigue 12 correos de Gmail (colegas de tu pareja son ideales).

## 2. Paquete para la tienda

Google Play pide **AAB** (Android App Bundle), no APK:

```bash
source "/c/Users/Soporte Inteccon/AndroidDev/env.sh"
npm run build:web && npx cap sync android
cd android && ./gradlew bundleRelease
# → android/app/build/outputs/bundle/release/app-release.aab
```

- Usa **Play App Signing**, que viene activado por defecto. La clave `misturnos-release.jks` queda como *upload key*.
- **Permiso de alarmas exactas:** la app declara `USE_EXACT_ALARM`. Google solo lo permite a apps de **alarma o calendario**. Si lo rechazan en la revisión, se cambia por `SCHEDULE_EXACT_ALARM`: el usuario lo concede en Ajustes, y la app ya tiene el botón «Abrir ajuste» para eso.

## 3. Ficha de la tienda (textos listos)

**Nombre (máx. 30):**
`Mis Turnos – Salud Colombia`

**Descripción corta (máx. 80):**
`Registra tus turnos y calcula horas, recargos, salario y seguridad social.`

**Descripción completa:**
```
Mis Turnos es la forma fácil de llevar tus turnos si trabajas en el sector salud en Colombia: enfermería, medicina, auxiliares, terapeutas y todo el personal asistencial.

📅 REGISTRA TUS TURNOS
• Calendario o lista, con turnos de mañana, tarde, día corrido, noche o con horario personalizado.
• Marcado rápido: elige el turno y toca los días para pasar tu cuadro del mes en segundos.
• Notas por día para cambios de turno, reemplazos y novedades.
• Festivos de Colombia calculados automáticamente.

💰 CALCULA LO QUE TE DEBEN PAGAR
• Horas ordinarias, nocturnas, dominicales, festivas y extras.
• Recargos según la reforma laboral (Ley 2466 de 2025): nocturno desde las 7 p. m., dominical y festivo progresivo.
• Contrato laboral o prestación de servicios (OPS).
• Seguridad social: salud, pensión, ARL, Fondo de Solidaridad Pensional y caja de compensación. Para independientes, el IBC sobre el 40 %.
• Neto estimado del mes.

🔔 NO OLVIDES NINGÚN TURNO
• Recordatorio antes de cada turno y, si quieres, la noche anterior.
• Widget «Próximo turno» en tu pantalla de inicio.

☁️ EN TODOS TUS DISPOSITIVOS
• Inicia sesión y tus turnos se sincronizan entre el celular y la web.
• Funciona sin internet.
• Exporta a Google Calendar o a Excel.

🎨 A TU GUSTO
• Temas claro, sepia, nocturno y OLED.

Los cálculos son una referencia y no reemplazan la liquidación oficial de tu empleador.
```

**Categoría:** Productividad (alternativa: Negocios)
**Correo de contacto:** rastreadorturnoscol@gmail.com
**Política de privacidad:** https://sebs101395.github.io/Turnos/privacidad.html

**Recursos gráficos** (en la carpeta [`store/`](store/)):

| Recurso | Archivo | Tamaño |
|---|---|---|
| Ícono | `store/icon-512.png` | 512 × 512 |
| Gráfico destacado | `store/feature-graphic.png` | 1024 × 500 |
| Capturas de teléfono (mín. 2) | `store/screenshot-*.png` | 1080 × 2400 |

## 4. Formulario «Seguridad de los datos» (respuestas)

- **¿La app recopila o comparte datos?** Sí recopila; **no comparte** con terceros.
- **¿Los datos están cifrados en tránsito?** Sí.
- **¿El usuario puede pedir que se borren?** Sí, desde la app y por correo.

| Tipo de dato | Recopilado | Compartido | Opcional | Finalidad |
|---|---|---|---|---|
| Información personal → **Correo electrónico** | Sí | No | Sí (solo si inicia sesión) | Funcionalidad de la app, administración de la cuenta |
| Información personal → **Nombre** (solo con Google) | Sí | No | Sí | Administración de la cuenta |
| Información financiera → **Otra información financiera** (salario, valor hora) | Sí | No | Sí | Funcionalidad de la app |
| Actividad en la app → **Otro contenido generado por el usuario** (turnos, notas) | Sí | No | Sí | Funcionalidad de la app |
| Calendario → **Eventos del calendario** | No | | | Los turnos no se leen del calendario del teléfono |

**Sin uso de datos para publicidad, analítica ni rastreo.**

## 5. Otros cuestionarios de la consola

- **Clasificación del contenido:** app de utilidad, sin violencia, sin contenido sexual, sin apuestas, sin interacción entre usuarios → *Apta para todo público*.
- **Público objetivo:** mayores de 18 años.
- **Anuncios:** No contiene anuncios.
- **Acceso a la app:** todo funciona sin cuenta. Si Google pide acceso para revisar la sincronización, se crea un usuario de prueba y se le pasan las instrucciones de acceso por correo.
- **Apps de salud:** no aplica; no maneja datos de salud. Responder que **no** es una app de salud.
- **Apps financieras:** no ofrece servicios financieros (solo cálculos de referencia) → *No*.

## 6. Orden recomendado

1. Completar la política y, si es posible, la revisión legal.
2. Crear la cuenta de desarrollador y verificar la identidad.
3. Subir el AAB a **Prueba cerrada**, agregar los 12 testers y esperar 14 días.
4. Corregir lo que reporten los testers.
5. Pedir acceso a **Producción**: Google revisa en 1 a 7 días.
