// app.js — Interfaz de "Mis Turnos". Datos guardados en el dispositivo (localStorage).
import {
  pad, ymd, addDays, weekday, shiftMinutes, holidayName, isDomFest, calcMonth, CATS, CAT_LABEL, ARL,
} from './calc.js';
import { Cloud } from './cloud.js';
import { SUPABASE_URL, SUPABASE_KEY } from './cloud-config.js';

const KEY = 'mis-turnos-v1';

const DEFAULT_TYPES = [
  { id: 'M', name: 'Mañana', abbr: 'M', start: '07:00', end: '13:00', color: '#e0a100' },
  { id: 'T', name: 'Tarde', abbr: 'T', start: '13:00', end: '19:00', color: '#e2662f' },
  { id: 'D', name: 'Día corrido', abbr: 'D', start: '07:00', end: '19:00', color: '#1f8a70' },
  { id: 'N', name: 'Noche', abbr: 'N', start: '19:00', end: '07:00', color: '#4b4fc4' },
];

const DEFAULT_SETTINGS = {
  tipo: 'laboral', // 'laboral' | 'prestacion'
  pago: 'mensual', // 'mensual' | 'hora'
  salario: 1750905,
  valorHora: 12000,
  smmlv: 1750905, // Decreto 1469 de 2025 (2026)
  auxValor: 249095, // Decreto 1470 de 2025 (2026)
  auxTransporte: true,
  extras: true,
  horasMes: 0, // 0 = automático según la ley
  recargosOPS: false,
  arlPaga: 'yo',
  arlClase: 3,
  ccf: 0,
  recordatorio: false, // solo en la app Android
  avisoMin: 60,
  nocheAntes: false, // aviso adicional la noche anterior
  nocheHora: '20:00',
};

// Funciones nativas: solo existen dentro del APK (ver native/entry.js)
const Native = window.Native?.isNative ? window.Native : null;
// Cuenta y sincronización (se crea al final si hay proyecto de Supabase configurado)
let cloud = null;
// Ajustes propios de cada dispositivo: no se sincronizan
// Política de privacidad (Ley 1581 de 2012): la versión aceptada queda guardada con los datos
const POLICY_URL = 'https://sebs101395.github.io/Turnos/privacidad.html';
const POLICY_VERSION = '2026-12-02';
const LOCAL_ONLY = ['tema', 'vista', 'recordatorio', 'avisoMin', 'nocheAntes', 'nocheHora'];

// ---------- Estado ----------
function normalize(d) {
  return {
    settings: { ...DEFAULT_SETTINGS, ...d.settings },
    types: d.types?.length ? d.types : structuredClone(DEFAULT_TYPES),
    shifts: d.shifts || [],
    notes: d.notes || {},
    meta: d.meta || {}, // marca de tiempo de cada elemento ('s:<id>', 'n:<fecha>', 'settings', 'types')
    deleted: d.deleted || {}, // elementos borrados y cuándo
    consent: d.consent || null, // autorización de tratamiento de datos { at, version }
  };
}
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && d.shifts) return normalize(d);
  } catch {}
  return normalize({});
}
let data = load();
/** Registra que un elemento cambió (para combinar cambios entre dispositivos). */
function touch(key) { data.meta[key] = Date.now(); delete data.deleted[key]; }
/** Registra que un elemento se borró. */
function tomb(key) { data.deleted[key] = Date.now(); delete data.meta[key]; }
function save() {
  saveLocal();
  cloud?.schedule();
}
function saveLocal() {
  const json = JSON.stringify(data);
  localStorage.setItem(KEY, json);
  if (Native) {
    Native.setStore(KEY, json).catch(() => {}); // copia en el almacenamiento nativo de Android
    scheduleReminders();
  }
}

// ---------- Recordatorios (app Android) ----------
let remTimer;
function scheduleReminders() {
  clearTimeout(remTimer);
  remTimer = setTimeout(syncReminders, 800);
}
const leadLabel = (min) => (min < 60 ? `Empieza en ${min} min` : `Empieza en ${min / 60} h`);
async function syncReminders() {
  if (!Native) return;
  const st = data.settings;
  let list = [];
  if (st.recordatorio && (await Native.notifPermission(false))) {
    const now = Date.now();
    const horizon = now + 45 * 864e5; // próximos 45 días
    const lead = (+st.avisoMin || 60) * 60000;
    const at = (date, hhmm) => {
      const [y, m, d] = date.split('-').map(Number);
      const [h, mi] = hhmm.split(':').map(Number);
      return new Date(y, m - 1, d, h, mi);
    };
    // Aviso antes de cada turno
    const items = data.shifts.map((s) => {
      const t = typeOf(s);
      const hol = holidayName(s.date);
      return {
        at: new Date(at(s.date, s.start).getTime() - lead),
        title: `Turno ${t.name} a las ${s.start}`,
        body: `${leadLabel(+st.avisoMin || 60)} · ${s.start}–${s.end}${hol ? ` · festivo (${hol})` : ''}`,
      };
    });
    // Aviso la noche anterior: uno por día con turnos, con todos los turnos de ese día
    if (st.nocheAntes) {
      const byDate = {};
      for (const s of data.shifts) (byDate[s.date] ||= []).push(s);
      for (const [date, list] of Object.entries(byDate)) {
        list.sort((a, b) => a.start.localeCompare(b.start));
        const when = at(addDays(date, -1), st.nocheHora || '20:00');
        if (when >= at(date, list[0].start)) continue; // el turno empieza antes de la hora del aviso
        const hol = holidayName(date);
        items.push({
          at: when,
          title: `Mañana: ${list.map((s) => `${typeOf(s).name} ${s.start}–${s.end}`).join(' y ')}`,
          body: `${dayLabel(date).replace(/^./, (c) => c.toUpperCase())}${hol ? ` · festivo (${hol})` : ''}`,
        });
      }
    }
    list = items
      .filter((x) => x.at.getTime() > now + 30000 && x.at.getTime() < horizon)
      .sort((a, b) => a.at - b.at)
      .slice(0, 60)
      .map((x, i) => ({ id: i + 1, ...x }));
  }
  try {
    ui.remInfo = await Native.replaceReminders(list);
  } catch (e) {
    ui.remInfo = { error: String(e?.message || e) };
  }
  const el = document.getElementById('remInfo');
  if (el) el.innerHTML = remInfoText();
}
function remInfoText() {
  const r = ui.remInfo;
  if (!data.settings.recordatorio) return 'Los avisos están desactivados.';
  if (!r) return 'Programando avisos…';
  if (r.error) return `No se pudieron programar los avisos: ${esc(r.error)}`;
  let t = r.count ? `${r.count} aviso${r.count === 1 ? '' : 's'} programado${r.count === 1 ? '' : 's'} para los próximos 45 días.` : 'No hay turnos próximos para avisar.';
  if (r.inexact) t += ' <span class="warn">Android puede retrasar los avisos unos minutos. Para que lleguen a la hora exacta, activa «Alarmas y recordatorios».</span> <button class="link" data-act="exactset">Abrir ajuste</button>';
  return t;
}

const today = new Date();
const todayStr = ymd(today.getFullYear(), today.getMonth() + 1, today.getDate());
const ui = { view: ['cal', 'sum', 'set'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'cal', y: today.getFullYear(), m: today.getMonth() + 1, brush: null, openDay: null };

// ---------- Utilidades ----------
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const fmt$ = (n) => money.format(Math.round(n));
const fmtH = (h) => `${(+h.toFixed(2)).toLocaleString('es-CO')} h`;
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const uid = () => Math.random().toString(36).slice(2, 10);
const typeOf = (sh) => data.types.find((t) => t.id === sh.typeId) || { abbr: 'P', name: 'Personalizado', color: '#7a8691' };
const shiftsOn = (d) => data.shifts.filter((s) => s.date === d).sort((a, b) => a.start.localeCompare(b.start));
const monthLabel = () => `${MONTHS[ui.m - 1]} ${ui.y}`;
const dayLabel = (d) => {
  const [y, m, dd] = d.split('-').map(Number);
  return `${DAYS[weekday(d)]} ${dd} de ${MONTHS[m - 1]}`;
};

function addShift(date, start, end, typeId) {
  const id = uid();
  data.shifts.push({ id, date, start, end, typeId });
  touch(`s:${id}`);
  save();
}
function removeShift(id) {
  data.shifts = data.shifts.filter((s) => s.id !== id);
  tomb(`s:${id}`);
  save();
}
function overlaps(date, start, end, ignoreId) {
  const a0 = toAbs(date, start), a1 = a0 + shiftMinutes(start, end);
  return data.shifts.some((s) => {
    if (s.id === ignoreId) return false;
    const b0 = toAbs(s.date, s.start), b1 = b0 + shiftMinutes(s.start, s.end);
    return a0 < b1 && b0 < a1;
  });
}
function toAbs(date, hhmm) {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  return Date.UTC(y, m - 1, d) / 60000 + h * 60 + mi;
}

// ---------- Tema ----------
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = data.settings.tema || 'auto';
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = t;
  // color de la barra del sistema en Android
  const eff = t === 'auto' ? (darkMQ.matches ? 'dark' : 'light') : t;
  document.querySelector('meta[name=theme-color]').content = { light: '#1f8a70', dark: '#182120', sepia: '#7a5a36', oled: '#000000' }[eff];
  Native?.setBars(eff === 'dark' || eff === 'oled');
}
darkMQ.addEventListener('change', applyTheme);
applyTheme();

// ---------- Render ----------
function render() {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.view === ui.view));
  const main = $('#main');
  if (ui.view === 'cal') main.innerHTML = renderCalendar();
  else if (ui.view === 'sum') main.innerHTML = renderSummary();
  else main.innerHTML = renderSettings();
  main.scrollTop = 0;
}

function monthNav() {
  return `<div class="monthnav">
    <button class="icon" data-act="prev" aria-label="Mes anterior">‹</button>
    <h2>${monthLabel()}</h2>
    <button class="icon" data-act="next" aria-label="Mes siguiente">›</button>
  </div>`;
}

const DAYS_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const crossesMidnight = (s) => shiftMinutes(s.start, s.end) + (+s.start.slice(0, 2) * 60 + +s.start.slice(3)) > 1440;

function renderList(daysInMonth) {
  let rows = '';
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = ymd(ui.y, ui.m, d);
    const hol = holidayName(ds);
    const shifts = shiftsOn(ds);
    const body = shifts.length
      ? shifts.map((s) => {
        const t = typeOf(s);
        return `<div class="lsh"><span class="chip" style="--c:${t.color}">${esc(t.abbr)}</span>
          <span class="lname">${esc(t.name)}</span>
          <span class="ltime">${s.start}–${s.end}${crossesMidnight(s) ? ' <small>+1</small>' : ''} · ${fmtH(shiftMinutes(s.start, s.end) / 60)}</span></div>`;
      }).join('')
      : '<span class="muted small">Libre</span>';
    const cls = ['lrow', isDomFest(ds) ? 'fest' : '', ds === todayStr ? 'today' : '', shifts.length ? '' : 'free'].join(' ');
    rows += `<button class="${cls}" data-day="${ds}">
      <div class="ldate"><b>${d}</b><span>${DAYS_SHORT[weekday(ds)]}</span></div>
      <div class="lbody">${hol ? `<span class="badge">${esc(hol)}</span>` : ''}${body}
        ${data.notes[ds] ? `<div class="lnote">📝 ${esc(data.notes[ds])}</div>` : ''}</div>
    </button>`;
  }
  return `<div class="list">${rows}</div>`;
}

function renderCalendar() {
  const lista = data.settings.vista === 'lista';
  const first = ymd(ui.y, ui.m, 1);
  const lead = (weekday(first) + 6) % 7; // lunes primero
  const daysInMonth = new Date(ui.y, ui.m, 0).getDate();
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<div class="cell empty"></div>';
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = ymd(ui.y, ui.m, d);
    const hol = holidayName(ds);
    const chips = shiftsOn(ds).map((s) => {
      const t = typeOf(s);
      return `<span class="chip" style="--c:${t.color}">${esc(t.abbr)}</span>`;
    }).join('');
    const cls = ['cell', isDomFest(ds) ? 'fest' : '', ds === todayStr ? 'today' : '', data.notes[ds] ? 'note' : ''].join(' ');
    cells += `<button class="${cls}" data-day="${ds}" ${hol ? `title="${esc(hol)}"` : ''}>
      <span class="num">${d}</span><span class="chips">${chips}</span></button>`;
  }
  const r = calcMonth(data.shifts, data.settings, ui.y, ui.m);
  const hols = [...Array(daysInMonth)].map((_, i) => ymd(ui.y, ui.m, i + 1)).filter(holidayName);

  const brushes = data.types.map((t) => `<button class="brush ${ui.brush === t.id ? 'on' : ''}" data-brush="${t.id}" style="--c:${t.color}">
      <b>${esc(t.abbr)}</b> ${esc(t.name)}</button>`).join('');

  return `${monthNav()}
  <div class="seg two" role="radiogroup" aria-label="Vista">
    <button role="radio" aria-checked="${!lista}" class="${!lista ? 'on' : ''}" data-vista="cal">▦ Calendario</button>
    <button role="radio" aria-checked="${lista}" class="${lista ? 'on' : ''}" data-vista="lista">☰ Lista</button>
  </div>
  <div class="brushbar">
    <span class="muted small">Marcar rápido:</span>
    ${brushes}
    <button class="brush erase ${ui.brush === 'erase' ? 'on' : ''}" data-brush="erase">✕ Borrar</button>
  </div>
  ${ui.brush ? `<p class="hint">${ui.brush === 'erase' ? 'Toca un día para borrar sus turnos.' : 'Toca los días para poner o quitar este turno.'} <button class="link" data-brush="${ui.brush}">Terminar</button></p>` : ''}
  ${lista ? renderList(daysInMonth) : `
  <div class="grid head">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x, i) => `<div class="${i === 6 ? 'fest' : ''}">${x}</div>`).join('')}</div>
  <div class="grid">${cells}</div>`}
  ${hols.length && !lista ?`<ul class="small muted holi">${hols.map((h) => `<li><b>${+h.slice(8)}</b> ${DAYS[weekday(h)]} · ${esc(holidayName(h))}</li>`).join('')}</ul>` : ''}
  <button class="card quick" data-go="sum">
    <div><span class="muted small">Turnos</span><b>${r.shiftsCount}</b></div>
    <div><span class="muted small">Horas</span><b>${fmtH(r.hours)}</b></div>
    <div><span class="muted small">${data.settings.tipo === 'laboral' ? 'Devengado' : 'Honorarios'}</span><b>${fmt$(r.devengado)}</b></div>
  </button>`;
}

function renderSummary() {
  const st = data.settings;
  const r = calcMonth(data.shifts, st, ui.y, ui.m);
  const laboral = st.tipo === 'laboral';
  const hoursRows = CATS.filter((c) => r.cats[c] > 0)
    .map((c) => `<tr><td>${CAT_LABEL[c]}</td><td class="num">${fmtH(r.cats[c])}</td></tr>`).join('');
  const lineRows = r.lines.map((l) => `<tr><td>${esc(l.label)}${l.hours != null ? `<span class="muted small"> · ${fmtH(l.hours)}</span>` : ''}</td><td class="num">${fmt$(l.amount)}</td></tr>`).join('');
  const apRows = r.aportes.map((a) => `<tr><td>${esc(a.label)}</td><td class="num">−${fmt$(a.amount)}</td></tr>`).join('');
  const domPct = Math.round(r.rules.dom * 100);

  return `${monthNav()}
  <div class="card hero">
    <span class="muted small">Neto estimado del mes</span>
    <div class="big">${fmt$(r.neto)}</div>
    <div class="eq">
      <span>${laboral ? 'Devengado' : 'Honorarios'} <b>${fmt$(r.devengado)}</b></span>
      <span>− Seguridad social <b>${fmt$(r.aportesTotal)}</b></span>
    </div>
    <div class="row3">
      <div><span class="muted small">Turnos</span><b>${r.shiftsCount}</b></div>
      <div><span class="muted small">Horas</span><b>${fmtH(r.hours)}</b></div>
      <div><span class="muted small">Valor hora</span><b>${fmt$(r.vh)}</b></div>
    </div>
  </div>

  <section class="card">
    <h3>Horas trabajadas</h3>
    ${hoursRows ? `<table>${hoursRows}<tr class="total"><td>Total</td><td class="num">${fmtH(r.hours)}</td></tr></table>` : '<p class="muted">Aún no hay turnos registrados este mes.</p>'}
    ${laboral && st.extras !== false ? `<p class="small muted">Las horas que pasan de ${fmtH(r.capHours)} en el mes cuentan como extra (jornada de ${r.rules.weekly} h semanales).</p>` : ''}
  </section>

  <section class="card">
    <h3>${laboral ? 'Devengado' : 'Honorarios'}</h3>
    <table>${lineRows}
      ${r.aux ? `<tr><td>Auxilio de transporte</td><td class="num">${fmt$(r.aux)}</td></tr>` : ''}
      <tr class="total"><td>Total</td><td class="num">${fmt$(r.devengado)}</td></tr>
    </table>
    ${laboral || st.recargosOPS ? `<p class="small muted">Recargos de este mes: nocturno 35 % (de 7 p. m. a 6 a. m.), dominical/festivo ${domPct} %.</p>` : ''}
  </section>

  <section class="card">
    <h3>Seguridad social</h3>
    ${r.aportes.length ? `<table>
      <tr><td>IBC (ingreso base de cotización)${laboral ? '' : '<span class="muted small"> · 40 % de los ingresos</span>'}</td><td class="num">${fmt$(r.ibc)}</td></tr>
      ${apRows}
      <tr class="total"><td>Total aportes${laboral ? ' (descuento de nómina)' : ' (planilla PILA)'}</td><td class="num">−${fmt$(r.aportesTotal)}</td></tr>
    </table>
    ${r.notes.map((n) => `<p class="small warn">${esc(n)}</p>`).join('')}
    ${laboral ? '' : '<p class="small muted">Como independiente, la planilla de este mes se paga mes vencido, en las fechas que te correspondan según los dos últimos dígitos de tu cédula.</p>'}`
    : '<p class="muted">Sin ingresos este mes.</p>'}
  </section>

  <section class="card">
    <h3>Resultado del mes</h3>
    <table>
      <tr><td>${laboral ? 'Total devengado (bruto)' : 'Total honorarios (bruto)'}</td><td class="num">${fmt$(r.devengado)}</td></tr>
      <tr><td>Seguridad social</td><td class="num">−${fmt$(r.aportesTotal)}</td></tr>
      <tr class="total grand"><td>Neto estimado</td><td class="num">${fmt$(r.neto)}</td></tr>
    </table>
  </section>

  <section class="card">
    <h3>Exportar y compartir</h3>
    <div class="btns">
      <button class="btn" data-act="ics">📅 Calendario (.ics)</button>
      <button class="btn" data-act="csv">📄 Planilla (.csv)</button>
    </div>
    <p class="small muted">El archivo .ics se puede importar en Google Calendar para compartir los turnos.</p>
  </section>

  <p class="small muted disclaimer">Cálculo de referencia; no reemplaza la liquidación oficial. No incluye retención en la fuente, prestaciones sociales ni descuentos propios de cada empleador.</p>`;
}

function renderSettings() {
  const st = data.settings;
  const sel = (v, x) => (v === x ? 'selected' : '');
  const types = data.types.map((t, i) => `<div class="typerow" data-i="${i}">
      <input type="color" value="${t.color}" data-tf="color" aria-label="Color">
      <input value="${esc(t.abbr)}" data-tf="abbr" maxlength="2" class="abbr" aria-label="Sigla">
      <input value="${esc(t.name)}" data-tf="name" aria-label="Nombre">
      <input type="time" value="${t.start}" data-tf="start" aria-label="Inicio">
      <input type="time" value="${t.end}" data-tf="end" aria-label="Fin">
      <button class="icon danger" data-deltype="${i}" aria-label="Eliminar">✕</button>
    </div>`).join('');

  const tema = st.tema || 'auto';
  const temas = [['auto', '🖥️', 'Sistema'], ['light', '☀️', 'Blanco'], ['sepia', '📜', 'Sepia'], ['dark', '🌙', 'Nocturno'], ['oled', '⚫', 'OLED']];
  return `<h2 class="pagetitle">Ajustes</h2>
  <section class="card form">
    <h3>Apariencia</h3>
    <div class="seg" role="radiogroup" aria-label="Tema">
      ${temas.map(([v, ic, n]) => `<button role="radio" aria-checked="${tema === v}" class="${tema === v ? 'on' : ''}" data-tema="${v}"><span>${ic}</span>${n}</button>`).join('')}
    </div>
  </section>
  ${cloud ? renderAccount() : ''}
  ${Native ? `<section class="card form">
    <h3>Recordatorios</h3>
    <label class="check"><input type="checkbox" data-s="recordatorio" ${st.recordatorio ? 'checked' : ''}> Avisarme antes de cada turno</label>
    ${st.recordatorio ? `<label>Anticipación
      <select data-s="avisoMin">${[[30, '30 minutos antes'], [60, '1 hora antes'], [120, '2 horas antes'], [720, '12 horas antes']].map(([v, n]) => `<option value="${v}" ${+st.avisoMin === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="check"><input type="checkbox" data-s="nocheAntes" ${st.nocheAntes ? 'checked' : ''}> También avisarme la noche anterior</label>
    ${st.nocheAntes ? `<label>Hora del aviso de la noche anterior<input type="time" data-s="nocheHora" value="${st.nocheHora || '20:00'}"></label>` : ''}
    <button class="btn" data-act="testnotif">Probar aviso</button>` : ''}
    <p class="small muted" id="remInfo">${remInfoText()}</p>
  </section>` : `<section class="card form">
    <h3>App para Android</h3>
    <p class="small muted">La app instalable incluye recordatorios antes de cada turno. ${cloud ? 'Inicia sesión con el mismo correo en la app y en la web, y tus datos se sincronizan solos.' : 'Los datos de la web no se pasan solos: usa «Exportar copia» aquí e «Importar copia» en la app.'}</p>
    <a class="btn" href="https://github.com/sebs101395/Turnos/releases/latest/download/MisTurnos.apk">⬇ Descargar APK</a>
  </section>`}

  <section class="card form">
    <h3>Vinculación y pago</h3>
    <label>Tipo de vinculación
      <select data-s="tipo">
        <option value="laboral" ${sel(st.tipo, 'laboral')}>Contrato laboral (empleada)</option>
        <option value="prestacion" ${sel(st.tipo, 'prestacion')}>Prestación de servicios (OPS / independiente)</option>
      </select></label>
    <label>Forma de pago
      <select data-s="pago">
        <option value="mensual" ${sel(st.pago, 'mensual')}>${st.tipo === 'laboral' ? 'Salario' : 'Honorarios'} mensual fijo</option>
        <option value="hora" ${sel(st.pago, 'hora')}>Por hora trabajada</option>
      </select></label>
    ${st.pago === 'mensual'
      ? `<label>${st.tipo === 'laboral' ? 'Salario básico mensual' : 'Honorarios mensuales'}<input type="number" inputmode="numeric" data-s="salario" value="${st.salario}"></label>`
      : `<label>Valor de la hora<input type="number" inputmode="numeric" data-s="valorHora" value="${st.valorHora}"></label>`}
    ${st.tipo === 'laboral' ? `
      <label class="check"><input type="checkbox" data-s="extras" ${st.extras !== false ? 'checked' : ''}> Calcular horas extra cuando se pase de la jornada del mes</label>
      <label class="check"><input type="checkbox" data-s="auxTransporte" ${st.auxTransporte ? 'checked' : ''}> Auxilio de transporte (si gana hasta 2 SMMLV)</label>`
    : `
      <label class="check"><input type="checkbox" data-s="recargosOPS" ${st.recargosOPS ? 'checked' : ''}> El contrato reconoce recargos nocturnos y dominicales</label>
      <label>ARL
        <select data-s="arlPaga">
          <option value="yo" ${sel(st.arlPaga, 'yo')}>La pago yo</option>
          <option value="contratante" ${sel(st.arlPaga, 'contratante')}>La paga el contratante</option>
        </select></label>
      ${st.arlPaga === 'yo' ? `<label>Clase de riesgo ARL
        <select data-s="arlClase">${[1, 2, 3, 4, 5].map((c) => `<option value="${c}" ${+st.arlClase === c ? 'selected' : ''}>Riesgo ${c} — ${(ARL[c] * 100).toFixed(3).replace('.', ',')} %</option>`).join('')}</select></label>` : ''}
      <label>Caja de compensación (opcional)
        <select data-s="ccf">
          <option value="0" ${+st.ccf === 0 ? 'selected' : ''}>No aporto</option>
          <option value="0.006" ${+st.ccf === 0.006 ? 'selected' : ''}>0,6 %</option>
          <option value="0.02" ${+st.ccf === 0.02 ? 'selected' : ''}>2 %</option>
        </select></label>`}
  </section>

  <section class="card form">
    <h3>Tipos de turno</h3>
    <p class="small muted">Si la hora de fin es menor que la de inicio, el turno termina al día siguiente.</p>
    <div class="types">${types}</div>
    <button class="btn" data-act="addtype">+ Agregar tipo de turno</button>
  </section>

  <section class="card form">
    <h3>Valores legales</h3>
    <label>Salario mínimo (SMMLV)<input type="number" inputmode="numeric" data-s="smmlv" value="${st.smmlv}"></label>
    ${st.tipo === 'laboral' ? `<label>Auxilio de transporte<input type="number" inputmode="numeric" data-s="auxValor" value="${st.auxValor}"></label>` : ''}
    <label>Horas ordinarias al mes <span class="muted small">(0 = automático según la jornada legal)</span><input type="number" inputmode="decimal" data-s="horasMes" value="${st.horasMes}"></label>
    <p class="small muted">Valores de 2026. Los recargos (nocturno desde las 7 p. m., dominical del 80 → 90 → 100 %) y la jornada máxima (46 → 44 → 42 h) se aplican automáticamente según la fecha de cada turno.</p>
  </section>

  <section class="card form">
    <h3>Copia de seguridad</h3>
    <p class="small muted">${cloud?.user ? 'Tus datos ya se guardan en la nube. Si quieres, también puedes exportar una copia en un archivo.' : 'Los datos se guardan solo en este dispositivo. Exporta una copia para pasarlos a otro celular.'}</p>
    <div class="btns">
      <button class="btn" data-act="backup">⬇ Exportar copia</button>
      <button class="btn" data-act="restore">⬆ Importar copia</button>
    </div>
    <input type="file" id="restoreFile" accept="application/json,.json" hidden>
    <button class="btn danger" data-act="wipe">Borrar todos los datos</button>
  </section>
  <p class="small muted center"><a href="${POLICY_URL}" target="_blank" rel="noopener">Política de privacidad y tratamiento de datos</a></p>`;
}

// ---------- Cuenta y sincronización ----------
function renderAccount() {
  if (cloud.user) {
    return `<section class="card form">
    <h3>Cuenta y sincronización</h3>
    <p>Sesión iniciada como <b>${esc(cloud.user.email)}</b></p>
    <p class="small muted" id="syncInfo">${syncText()}</p>
    <div class="btns">
      <button class="btn" data-act="syncnow">⟳ Sincronizar ahora</button>
      <button class="btn" data-act="logout">Cerrar sesión</button>
    </div>
    <button class="btn danger" data-act="delaccount">Eliminar mi cuenta y mis datos de la nube</button>
    <p class="small muted"><a href="${POLICY_URL}" target="_blank" rel="noopener">Política de privacidad y tratamiento de datos</a></p>
  </section>`;
  }
  return `<section class="card form">
    <h3>Cuenta y sincronización</h3>
    <p class="small muted">Inicia sesión para guardar tus turnos en la nube y usarlos igual en la app y en la web. Los turnos que ya tienes en este dispositivo se suben automáticamente.</p>
    <label class="check"><input type="checkbox" id="consent" ${data.consent ? 'checked' : ''}> <span>Acepto la <a href="${POLICY_URL}" target="_blank" rel="noopener">política de privacidad</a> y autorizo el tratamiento de mis datos personales (Ley 1581 de 2012).</span></label>
    ${ui.google && !ui.authEmail ? `<button class="btn google" data-act="google">${GOOGLE_ICON} Continuar con Google</button>
    <p class="small muted or">o con tu correo</p>` : ''}
    ${ui.authEmail
      ? `<p class="small">Enviamos un código a <b>${esc(ui.authEmail)}</b>. Si no llega en un minuto, revisa la carpeta de spam.</p>
      <label>Código<input id="authCode" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="123456"></label>
      <div class="btns"><button class="btn" data-act="verify">Entrar</button><button class="btn" data-act="authback">Cambiar correo</button></div>`
      : `<label>Correo electrónico<input id="authEmail" type="email" inputmode="email" autocomplete="email" placeholder="tu@correo.com"></label>
      <button class="btn" data-act="sendcode">Enviar código</button>`}
    <p class="small warn" id="authMsg"></p>
  </section>`;
}
const GOOGLE_ICON = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.6 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.7l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>';
const needConsent = () => {
  if (data.consent) return false;
  const m = $('#authMsg');
  if (m) m.textContent = 'Para continuar, acepta la política de privacidad.';
  return true;
};
/** Termina el inicio de sesión con Google cuando el navegador devuelve el código. */
function finishGoogle(code, error) {
  ui.view = 'set';
  if (error) { render(); alert(`No se pudo iniciar sesión con Google: ${error}`); return; }
  cloud.exchangeCode(code)
    .then(() => { toast('Sesión iniciada'); render(); })
    .catch((e) => { render(); alert(e.message); });
}
const ago = (t) => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'hace un momento';
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  return `a las ${new Date(t).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}`;
};
function syncText() {
  const st = cloud.status;
  if (st.state === 'syncing') return 'Sincronizando…';
  if (st.state === 'error') return `<span class="warn">No se pudo sincronizar: ${esc(st.error)}</span>`;
  if (st.state === 'offline') return 'Sin conexión. Los cambios quedan guardados en este dispositivo y se suben al volver la conexión.';
  if (st.last) return `Todo sincronizado (${ago(st.last)}).`;
  return 'Pendiente de sincronizar.';
}
/** Documento que se sube a la nube: todo menos los ajustes propios del dispositivo. */
function cloudDoc() {
  const settings = { ...data.settings };
  for (const k of LOCAL_ONLY) delete settings[k];
  return { shifts: data.shifts, notes: data.notes, settings, types: data.types, consent: data.consent, meta: data.meta, deleted: data.deleted };
}
/** Aplica lo que llegó de la nube, conservando los ajustes propios del dispositivo. */
function applyCloudDoc(doc) {
  const keep = Object.fromEntries(LOCAL_ONLY.filter((k) => data.settings[k] !== undefined).map((k) => [k, data.settings[k]]));
  data = normalize({ ...doc, settings: { ...doc.settings, ...keep } });
  saveLocal();
  applyTheme();
  const dlg = $('#day');
  if (dlg.open && ui.openDay && document.activeElement?.id !== 'dayNote') openDay(ui.openDay);
  render();
}
let lastUser;
function updateCloudUI() {
  const st = cloud.status;
  const badge = $('#cloudBadge');
  badge.hidden = !cloud.user;
  badge.textContent = st.state === 'syncing' ? '⟳' : st.state === 'error' || st.state === 'offline' ? '⚠' : '☁';
  badge.title = cloud.user ? syncText().replace(/<[^>]+>/g, '') : '';
  badge.classList.toggle('bad', st.state === 'error' || st.state === 'offline');
  const userNow = cloud.user?.id || null;
  if (userNow !== lastUser) { lastUser = userNow; if (ui.view === 'set') render(); return; }
  const info = $('#syncInfo');
  if (info) info.innerHTML = syncText();
}

// ---------- Hoja del día ----------
function openDay(d) {
  ui.openDay = d;
  const dlg = $('#day');
  const hol = holidayName(d);
  const list = shiftsOn(d).map((s) => {
    const t = typeOf(s);
    const cruza = shiftMinutes(s.start, s.end) + (+s.start.slice(0, 2) * 60 + +s.start.slice(3)) > 1440;
    return `<li><span class="chip" style="--c:${t.color}">${esc(t.abbr)}</span>
      <span class="grow">${esc(t.name)}<br><span class="muted small">${s.start}–${s.end}${cruza ? ' (+1 día)' : ''} · ${fmtH(shiftMinutes(s.start, s.end) / 60)}</span></span>
      <button class="icon danger" data-del="${s.id}" aria-label="Quitar">✕</button></li>`;
  }).join('');
  $('#dayBody').innerHTML = `
    <header class="dayhead">
      <div><h3>${dayLabel(d)}</h3>${hol ? `<span class="badge">Festivo: ${esc(hol)}</span>` : weekday(d) === 0 ? '<span class="badge">Domingo</span>' : ''}</div>
      <button class="icon" data-act="close" aria-label="Cerrar">✕</button>
    </header>
    ${list ? `<ul class="shiftlist">${list}</ul>` : '<p class="muted">Sin turnos este día.</p>'}
    <h4>Agregar turno</h4>
    <div class="addgrid">${data.types.map((t) => `<button class="add" data-add="${t.id}" style="--c:${t.color}"><b>${esc(t.abbr)}</b><span>${esc(t.name)}</span><small>${t.start}–${t.end}</small></button>`).join('')}</div>
    <details class="custom"><summary>Horario personalizado</summary>
      <div class="row"><input type="time" id="cStart" value="07:00"><span>a</span><input type="time" id="cEnd" value="19:00"><button class="btn" data-act="addcustom">Agregar</button></div>
    </details>
    <label class="notelabel">Nota del día<textarea id="dayNote" rows="2" placeholder="Ej.: cambio de turno con Ana, reemplazo…">${esc(data.notes[d] || '')}</textarea></label>
    <p id="dayMsg" class="small warn"></p>`;
  if (!dlg.open) dlg.showModal();
}
function refreshDay() {
  if (ui.openDay) openDay(ui.openDay);
  render();
}
function tryAdd(d, start, end, typeId) {
  if (overlaps(d, start, end)) {
    const msg = $('#dayMsg');
    if (msg) msg.textContent = 'Ese horario se cruza con otro turno ya registrado.';
    else toast('Ese turno se cruza con otro ya registrado');
    return false;
  }
  addShift(d, start, end, typeId);
  return true;
}

// ---------- Archivos ----------
function download(name, mime, text) {
  if (Native) {
    // En Android se abre el menú "Compartir" (Drive, WhatsApp, Archivos, Google Calendar…)
    Native.shareFile(name, mime, text).catch((e) => {
      if (!/cancel/i.test(String(e?.message || e))) toast('No se pudo compartir el archivo');
    });
    return;
  }
  const blob = new Blob([text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const monthShifts = () => data.shifts.filter((s) => s.date.startsWith(`${ui.y}-${pad(ui.m)}`)).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

function exportCSV() {
  const rows = [['Fecha', 'Día', 'Turno', 'Inicio', 'Fin', 'Horas', 'Festivo', 'Nota']];
  for (const s of monthShifts()) {
    rows.push([s.date, DAYS[weekday(s.date)], typeOf(s).name, s.start, s.end, String(shiftMinutes(s.start, s.end) / 60).replace('.', ','), holidayName(s.date) || '', data.notes[s.date] || '']);
  }
  const csv = '﻿' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  download(`turnos-${ui.y}-${pad(ui.m)}.csv`, 'text/csv;charset=utf-8', csv);
}
function exportICS() {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const dt = (d, t) => d.replace(/-/g, '') + 'T' + t.replace(':', '') + '00';
  const ev = monthShifts().map((s) => {
    const endDate = shiftMinutes(s.start, s.end) + (+s.start.slice(0, 2) * 60 + +s.start.slice(3)) > 1440 ? addDays(s.date, 1) : s.date;
    return ['BEGIN:VEVENT', `UID:${s.id}@mis-turnos`, `DTSTAMP:${stamp}`,
      `DTSTART;TZID=America/Bogota:${dt(s.date, s.start)}`, `DTEND;TZID=America/Bogota:${dt(endDate, s.end)}`,
      `SUMMARY:Turno ${typeOf(s).name}`, 'END:VEVENT'].join('\r\n');
  });
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mis Turnos//ES', 'CALSCALE:GREGORIAN', ...ev, 'END:VCALENDAR'].join('\r\n');
  download(`turnos-${ui.y}-${pad(ui.m)}.ics`, 'text/calendar', ics);
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2500);
}

// ---------- Eventos ----------
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const ds = b.dataset;

  if (ds.vista) { data.settings.vista = ds.vista; save(); render(); return; }
  if (ds.tema) { data.settings.tema = ds.tema; save(); applyTheme(); render(); return; }
  if (ds.view) { ui.view = ds.view; ui.brush = null; history.replaceState(null, '', '#' + ds.view); render(); return; }
  if (ds.go) { ui.view = ds.go; history.replaceState(null, '', '#' + ds.go); render(); return; }
  if (ds.brush) { ui.brush = ui.brush === ds.brush ? null : ds.brush; render(); return; }

  if (ds.day) {
    const d = ds.day;
    if (ui.brush === 'erase') {
      for (const s of data.shifts) if (s.date === d) tomb(`s:${s.id}`);
      data.shifts = data.shifts.filter((s) => s.date !== d);
      save(); render();
    } else if (ui.brush) {
      const existing = data.shifts.find((s) => s.date === d && s.typeId === ui.brush);
      if (existing) removeShift(existing.id);
      else {
        const t = data.types.find((x) => x.id === ui.brush);
        tryAdd(d, t.start, t.end, t.id);
      }
      render();
    } else openDay(d);
    return;
  }
  if (ds.add) {
    const t = data.types.find((x) => x.id === ds.add);
    if (tryAdd(ui.openDay, t.start, t.end, t.id)) refreshDay();
    return;
  }
  if (ds.del) { removeShift(ds.del); refreshDay(); return; }
  if (ds.deltype) {
    const i = +ds.deltype;
    if (confirm(`¿Eliminar el tipo "${data.types[i].name}"? Los turnos ya registrados se conservan.`)) {
      data.types.splice(i, 1); touch('types'); save(); render();
    }
    return;
  }

  switch (ds.act) {
    case 'prev': ui.m--; if (ui.m < 1) { ui.m = 12; ui.y--; } render(); break;
    case 'next': ui.m++; if (ui.m > 12) { ui.m = 1; ui.y++; } render(); break;
    case 'close': $('#day').close(); break;
    case 'addcustom': {
      const s = $('#cStart').value, en = $('#cEnd').value;
      if (!s || !en || s === en) { $('#dayMsg').textContent = 'Revisa el horario.'; break; }
      if (tryAdd(ui.openDay, s, en, 'custom')) refreshDay();
      break;
    }
    case 'testnotif':
      Native?.testNotification().then(() => toast('Llegará un aviso de prueba en 5 segundos')).catch(() => toast('No se pudo programar el aviso'));
      break;
    case 'exactset': Native?.openExactAlarmSettings(); break;
    case 'csv': exportCSV(); break;
    case 'ics': exportICS(); break;
    case 'addtype':
      data.types.push({ id: uid(), name: 'Nuevo turno', abbr: 'X', start: '07:00', end: '13:00', color: '#8a5cc2' });
      touch('types'); save(); render(); break;
    case 'backup':
      download(`mis-turnos-copia-${todayStr}.json`, 'application/json', JSON.stringify({ app: 'mis-turnos', version: 1, ...data }, null, 2));
      break;
    case 'restore': $('#restoreFile').click(); break;
    case 'wipe':
      if (confirm(cloud?.user
        ? '¿Borrar todos los turnos, notas y ajustes de este dispositivo y de la nube? No se puede deshacer.'
        : '¿Borrar todos los turnos, notas y ajustes de este dispositivo? No se puede deshacer.')) {
        const old = data;
        data = normalize({});
        for (const s of old.shifts) tomb(`s:${s.id}`);
        for (const n of Object.keys(old.notes)) tomb(`n:${n}`);
        touch('settings'); touch('types');
        save(); applyTheme(); render(); toast('Datos borrados');
      }
      break;
    case 'google': {
      if (needConsent()) break;
      b.disabled = true;
      const redirect = Native ? Native.authRedirect : location.origin + location.pathname;
      cloud.googleAuthUrl(redirect)
        .then((url) => (Native ? Native.openAuth(url) : location.assign(url)))
        .catch((err) => { $('#authMsg').textContent = err.message; })
        .finally(() => { b.disabled = false; });
      break;
    }
    case 'sendcode': {
      if (needConsent()) break;
      const email = $('#authEmail').value.trim();
      if (!/^\S+@\S+\.\S+$/.test(email)) { $('#authMsg').textContent = 'Escribe un correo válido.'; break; }
      b.disabled = true;
      cloud.sendCode(email)
        .then(() => { ui.authEmail = email; render(); $('#authCode')?.focus(); })
        .catch((err) => { $('#authMsg').textContent = err.message; b.disabled = false; });
      break;
    }
    case 'verify': {
      const code = $('#authCode').value.replace(/\D/g, '');
      if (code.length < 6) { $('#authMsg').textContent = 'Escribe el código que llegó al correo.'; break; }
      b.disabled = true;
      cloud.verifyCode(ui.authEmail, code)
        .then(() => { ui.authEmail = null; toast('Sesión iniciada'); render(); })
        .catch((err) => { $('#authMsg').textContent = err.message; b.disabled = false; });
      break;
    }
    case 'authback': ui.authEmail = null; render(); break;
    case 'syncnow': cloud?.sync(); break;
    case 'logout':
      if (confirm('¿Cerrar sesión? Tus datos siguen guardados en este dispositivo y en la nube.')) cloud.signOut().then(render);
      break;
    case 'delaccount':
      if (confirm('¿Eliminar tu cuenta y todos tus datos guardados en la nube? Los datos de este dispositivo se conservan. No se puede deshacer.')) {
        cloud.deleteAccount().then(() => { toast('Cuenta eliminada'); render(); }).catch((err) => alert(err.message));
      }
      break;
  }
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset.s) {
    const k = el.dataset.s;
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (el.type === 'number' || ['arlClase', 'ccf', 'avisoMin'].includes(k)) v = Number(v) || 0;
    if (k === 'recordatorio' && v && Native && !(await Native.notifPermission(true))) {
      el.checked = false;
      alert('Para recibir avisos, permite las notificaciones de Mis Turnos en los ajustes de Android.');
      return;
    }
    data.settings[k] = v;
    if (!LOCAL_ONLY.includes(k)) touch('settings');
    save();
    if (k === 'recordatorio' || k === 'nocheAntes') { ui.remInfo = null; render(); return; }
    if (['tipo', 'pago', 'arlPaga'].includes(k)) render();
    else toast('Guardado');
    return;
  }
  if (el.dataset.tf) {
    const i = +el.closest('.typerow').dataset.i;
    data.types[i][el.dataset.tf] = el.value;
    touch('types');
    save();
    toast('Guardado');
    return;
  }
  if (el.id === 'consent') {
    if (el.checked) { data.consent = { at: new Date().toISOString(), version: POLICY_VERSION }; touch('consent'); }
    else { data.consent = null; tomb('consent'); }
    save();
    $('#authMsg').textContent = '';
    return;
  }
  if (el.id === 'restoreFile' && el.files[0]) {
    try {
      const d = JSON.parse(await el.files[0].text());
      if (!Array.isArray(d.shifts)) throw new Error();
      if (!confirm(`La copia tiene ${d.shifts.length} turnos. ¿Reemplazar los datos actuales?`)) return;
      // La copia reemplaza todo: se marca como el cambio más reciente para que también gane en la nube.
      const old = data;
      data = normalize({ ...d, meta: {}, deleted: {} });
      for (const s of old.shifts) if (!data.shifts.some((x) => x.id === s.id)) tomb(`s:${s.id}`);
      for (const n of Object.keys(old.notes)) if (!(n in data.notes)) tomb(`n:${n}`);
      for (const s of data.shifts) touch(`s:${s.id}`);
      for (const n of Object.keys(data.notes)) touch(`n:${n}`);
      touch('settings'); touch('types');
      save(); applyTheme(); render(); toast('Copia importada');
    } catch { alert('El archivo no es una copia válida de Mis Turnos.'); }
    el.value = '';
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'dayNote' && ui.openDay) {
    const v = e.target.value.trim();
    if (v) { data.notes[ui.openDay] = v; touch(`n:${ui.openDay}`); } else { delete data.notes[ui.openDay]; tomb(`n:${ui.openDay}`); }
    save();
  }
});

const dlg = $('#day');
dlg.addEventListener('close', () => { ui.openDay = null; render(); });
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // tocar fuera cierra

if (SUPABASE_URL && SUPABASE_KEY) {
  cloud = new Cloud({ url: SUPABASE_URL, key: SUPABASE_KEY, getDoc: cloudDoc, applyDoc: applyCloudDoc, onChange: updateCloudUI });
  lastUser = cloud.user?.id || null;
  updateCloudUI();
  cloud.sync();
  // ¿Está activo el inicio de sesión con Google en Supabase?
  cloud.providers().then((p) => { ui.google = !!p.google; if (ui.view === 'set' && !cloud.user) render(); });
  // Regreso desde Google en la web: ?code=... (o ?error=...)
  const qp = new URLSearchParams(location.search);
  if (qp.has('code') || qp.has('error')) {
    history.replaceState(null, '', `${location.pathname}#set`);
    finishGoogle(qp.get('code'), qp.has('error') ? qp.get('error_description') || qp.get('error') : null);
  }
  // Regreso desde Google en la app Android: co.misturnos.app://login?code=...
  Native?.onAuthRedirect((u) => finishGoogle(u.searchParams.get('code'), u.searchParams.has('error') ? u.searchParams.get('error_description') || u.searchParams.get('error') : null));
  window.addEventListener('online', () => cloud.sync());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') cloud.sync(); });
  setInterval(() => { if (document.visibilityState === 'visible') cloud.sync(); }, 120000);
}

render();

if (Native) {
  // Si Android borró los datos del WebView, recuperarlos de la copia nativa.
  if (!localStorage.getItem(KEY)) {
    Native.getStore(KEY).then((v) => {
      if (v) { localStorage.setItem(KEY, v); data = load(); applyTheme(); render(); scheduleReminders(); }
    }).catch(() => {});
  } else {
    Native.setStore(KEY, localStorage.getItem(KEY)).catch(() => {});
  }
  // Botón "atrás": cierra la hoja del día, sale del modo pincel o vuelve al calendario antes de salir.
  Native.onBack(() => {
    const dlg = $('#day');
    if (dlg.open) { dlg.close(); return true; }
    if (ui.brush) { ui.brush = null; render(); return true; }
    if (ui.view !== 'cal') { ui.view = 'cal'; render(); return true; }
    return false;
  });
  Native.onResume(() => { render(); scheduleReminders(); cloud?.sync(); });
  scheduleReminders();
}

if (!Native && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  // Al instalarse una versión nueva, recargar una vez para mostrarla.
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); }
  });
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      reg.update();
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update(); });
    })
    .catch(() => {});
}
