# Mis Turnos

PWA para registrar los turnos de personal de salud en Colombia y estimar las horas, los recargos, el salario y los aportes a seguridad social de cada mes.

## Cómo probarla

**En el computador**

```
python -m http.server 8765
```

Luego abre http://127.0.0.1:8765. Las pruebas de cálculo están en http://127.0.0.1:8765/tests/tests.html.

**En el celular**

Publica la carpeta en un hosting gratuito con HTTPS. La opción más rápida es arrastrarla a https://app.netlify.com/drop; también sirven GitHub Pages o Vercel. Abre la URL en Chrome y elige *Menú ⋮ → Agregar a la pantalla principal* para instalarla como app.

**App Android (APK)**: ver [ANDROID.md](ANDROID.md).

## Archivos

| Archivo | Qué hace |
|---|---|
| `calc.js` | Festivos de Colombia, reglas por fecha (recargos y jornada) y liquidación mensual |
| `app.js` | Interfaz: calendario, resumen, ajustes, exportaciones |
| `styles.css` | Estilos (modo claro y oscuro) |
| `sw.js`, `manifest.webmanifest` | Instalación como app y funcionamiento sin internet |
| `tests/tests.html` | Pruebas de cálculo |

## Reglas aplicadas

- **Festivos**: Ley 51 de 1983 (Ley Emiliani), con los festivos que dependen de la Semana Santa.
- **Jornada nocturna**: de 7 p. m. a 6 a. m. desde el 25-dic-2025; antes, desde las 9 p. m. (Ley 2466 de 2025).
- **Recargo dominical/festivo** (Ley 2466 de 2025):

  | Desde | Recargo |
  |---|---|
  | jul-2025 | 80 % |
  | jul-2026 | 90 % |
  | jul-2027 | 100 % |

- **Recargo nocturno**: 35 %.
- **Horas extra**: diurna 125 %, nocturna 175 %, más el recargo dominical si cae en domingo o festivo.
- **Jornada máxima semanal** (Ley 2101 de 2021): 44 h desde el 15-jul-2025 y 42 h desde el 15-jul-2026. Horas ordinarias al mes = jornada ÷ 6 × 30.
- **Seguridad social, contrato laboral**: salud 4 % y pensión 4 %, más el Fondo de Solidaridad Pensional cuando el IBC es de 4 SMMLV o más.
- **Seguridad social, prestación de servicios**: IBC = 40 % de los ingresos, con mínimo de 1 SMMLV y máximo de 25. Salud 12,5 %, pensión 16 %, ARL según la clase de riesgo, FSP y caja de compensación opcional.
- **Valores de 2026**: SMMLV $1.750.905 y auxilio de transporte $249.095. Se pueden editar en Ajustes.

Los turnos que cruzan la medianoche se asignan al mes del día en que empiezan. Las horas extra se calculan contra la jornada mensual, en orden cronológico.
