// calc.js — Reglas laborales de Colombia y liquidación mensual de turnos.
// Todo trabaja con fechas 'YYYY-MM-DD' y minutos del día, sin zonas horarias.

export const pad = (n) => String(n).padStart(2, '0');
export const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`; // m: 1-12

export function parseYmd(s) {
  const [y, m, d] = s.split('-').map(Number);
  return { y, m, d };
}
export function addDays(s, n) {
  const { y, m, d } = parseYmd(s);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}
/** 0 = domingo … 6 = sábado */
export function weekday(s) {
  const { y, m, d } = parseYmd(s);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
export const toMin = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
/** Duración de un turno en minutos (si termina antes o igual a la hora de inicio, cruza la medianoche). */
export function shiftMinutes(start, end) {
  const s = toMin(start);
  let e = toMin(end);
  if (e <= s) e += 1440;
  return e - s;
}

// ---------- Festivos de Colombia (Ley 51 de 1983, "Ley Emiliani") ----------

function easter(y) {
  // Algoritmo anónimo gregoriano (Meeus/Jones/Butcher)
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(y, month, day);
}
const nextMonday = (s) => {
  const w = weekday(s);
  return w === 1 ? s : addDays(s, (8 - w) % 7);
};

const holidayCache = new Map();
/** Map 'YYYY-MM-DD' -> nombre del festivo */
export function holidays(y) {
  if (holidayCache.has(y)) return holidayCache.get(y);
  const map = new Map();
  const fixed = [
    ['01-01', 'Año Nuevo'], ['05-01', 'Día del Trabajo'], ['07-20', 'Día de la Independencia'],
    ['08-07', 'Batalla de Boyacá'], ['12-08', 'Inmaculada Concepción'], ['12-25', 'Navidad'],
  ];
  const moved = [
    ['01-06', 'Reyes Magos'], ['03-19', 'San José'], ['06-29', 'San Pedro y San Pablo'],
    ['08-15', 'Asunción de la Virgen'], ['10-12', 'Día de la Raza'], ['11-01', 'Todos los Santos'],
    ['11-11', 'Independencia de Cartagena'],
  ];
  for (const [md, n] of fixed) map.set(`${y}-${md}`, n);
  for (const [md, n] of moved) map.set(nextMonday(`${y}-${md}`), n);
  const e = easter(y);
  map.set(addDays(e, -3), 'Jueves Santo');
  map.set(addDays(e, -2), 'Viernes Santo');
  map.set(addDays(e, 43), 'Ascensión del Señor');
  map.set(addDays(e, 64), 'Corpus Christi');
  map.set(addDays(e, 71), 'Sagrado Corazón');
  holidayCache.set(y, map);
  return map;
}
export const holidayName = (s) => holidays(parseYmd(s).y).get(s) || null;
export const isDomFest = (s) => weekday(s) === 0 || holidayName(s) !== null;

// ---------- Reglas que cambian con la fecha ----------
// Ley 2466 de 2025 (recargo dominical progresivo; nocturno desde las 7 p. m. desde el 25-dic-2025)
// Ley 2101 de 2021 (reducción gradual de la jornada máxima semanal).
export function rulesFor(date) {
  const dom = date < '2025-07-01' ? 0.75 : date < '2026-07-01' ? 0.8 : date < '2027-07-01' ? 0.9 : 1.0;
  const nightStart = date < '2025-12-25' ? 21 * 60 : 19 * 60;
  const weekly = date < '2023-07-15' ? 48 : date < '2024-07-15' ? 47 : date < '2025-07-15' ? 46 : date < '2026-07-15' ? 44 : 42;
  return { dom, nightStart, nightEnd: 6 * 60, nocturno: 0.35, weekly };
}

// ---------- Seguridad social ----------
/** Fondo de Solidaridad Pensional según IBC en SMMLV */
export function fspPct(ibc, smmlv) {
  const x = ibc / smmlv;
  if (x < 4) return 0;
  if (x < 16) return 0.01;
  if (x < 17) return 0.012;
  if (x < 18) return 0.014;
  if (x < 19) return 0.016;
  if (x < 20) return 0.018;
  return 0.02;
}
export const ARL = { 1: 0.00522, 2: 0.01044, 3: 0.02436, 4: 0.0435, 5: 0.0696 };
const roundUp100 = (x) => Math.ceil(x / 100) * 100; // la PILA redondea los aportes a la centena superior

export const CATS = ['ordD', 'ordN', 'ordDF', 'ordNF', 'extD', 'extN', 'extDF', 'extNF'];
export const CAT_LABEL = {
  ordD: 'Ordinaria diurna',
  ordN: 'Ordinaria nocturna',
  ordDF: 'Dominical/festiva diurna',
  ordNF: 'Dominical/festiva nocturna',
  extD: 'Extra diurna',
  extN: 'Extra nocturna',
  extDF: 'Extra dominical/festiva diurna',
  extNF: 'Extra dominical/festiva nocturna',
};

const RECARGO_LABEL = {
  ordN: 'Recargo nocturno',
  ordDF: 'Recargo dominical/festivo diurno',
  ordNF: 'Recargo dominical/festivo nocturno',
  extD: 'Horas extra diurnas',
  extN: 'Horas extra nocturnas',
  extDF: 'Horas extra dominicales/festivas diurnas',
  extNF: 'Horas extra dominicales/festivas nocturnas',
};

/** Factor que se paga por cada hora de la categoría (sobre el valor hora). En horas ordinarias es solo el recargo. */
function factor(cat, r) {
  switch (cat) {
    case 'ordD': return 0;
    case 'ordN': return r.nocturno;
    case 'ordDF': return r.dom;
    case 'ordNF': return r.nocturno + r.dom;
    case 'extD': return 1.25;
    case 'extN': return 1.75;
    case 'extDF': return 1.25 + r.dom;
    case 'extNF': return 1.75 + r.dom;
  }
  return 0;
}

/**
 * Liquida un mes.
 * Los turnos se asignan al mes del día en que empiezan.
 * @param {Array<{date:string,start:string,end:string}>} shifts
 * @param {object} st ajustes
 */
export function calcMonth(shifts, st, year, month) {
  const prefix = `${year}-${pad(month)}`;
  const list = shifts
    .filter((s) => s.date.startsWith(prefix))
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

  const laboral = st.tipo === 'laboral';
  const first = `${prefix}-01`;
  const capHours = st.horasMes > 0 ? st.horasMes : (rulesFor(first).weekly / 6) * 30;
  const capMin = capHours * 60;
  const useExtras = laboral && st.extras !== false;

  const cats = Object.fromEntries(CATS.map((c) => [c, { min: 0, fmin: 0 }]));
  const info = new Map();
  const dayInfo = (d) => {
    if (!info.has(d)) info.set(d, { r: rulesFor(d), fest: isDomFest(d) });
    return info.get(d);
  };

  let worked = 0;
  for (const sh of list) {
    const s = toMin(sh.start);
    const e = s + shiftMinutes(sh.start, sh.end);
    const days = [sh.date, addDays(sh.date, 1)];
    for (let m = s; m < e; m++) {
      const { r, fest } = dayInfo(days[m >= 1440 ? 1 : 0]);
      const mod = m % 1440;
      const night = mod >= r.nightStart || mod < r.nightEnd;
      const extra = useExtras && worked >= capMin;
      const cat = (extra ? 'ext' : 'ord') + (night ? 'N' : 'D') + (fest ? 'F' : '');
      cats[cat].min += 1;
      cats[cat].fmin += factor(cat, r);
      worked += 1;
    }
  }

  const smmlv = st.smmlv;
  const pagoHora = st.pago === 'hora';
  const vh = pagoHora ? st.valorHora : st.salario / capHours;
  const ordMin = cats.ordD.min + cats.ordN.min + cats.ordDF.min + cats.ordNF.min;

  const lines = [];
  const base = pagoHora ? (ordMin / 60) * vh : st.salario;
  lines.push({
    key: 'base',
    label: pagoHora
      ? (laboral ? 'Horas ordinarias' : 'Honorarios por horas')
      : (laboral ? 'Salario básico' : 'Honorarios mensuales'),
    hours: pagoHora ? ordMin / 60 : null,
    amount: base,
  });

  const conRecargos = laboral || st.recargosOPS;
  if (conRecargos) {
    for (const c of CATS) {
      if (c === 'ordD' || cats[c].min === 0) continue;
      lines.push({
        key: c,
        label: RECARGO_LABEL[c],
        hours: cats[c].min / 60,
        amount: (cats[c].fmin / 60) * vh,
      });
    }
  }
  const bruto = lines.reduce((a, l) => a + l.amount, 0);

  let aux = 0;
  if (laboral && st.auxTransporte && worked > 0 && base <= 2 * smmlv) aux = st.auxValor;

  // Seguridad social
  const notes = [];
  const aportes = [];
  let ibc = 0;
  if (worked > 0 || (!pagoHora && bruto > 0)) {
    if (laboral) {
      ibc = Math.min(Math.max(bruto, smmlv), 25 * smmlv);
      if (bruto < smmlv) notes.push('El IBC se ajustó al salario mínimo (mínimo legal de cotización).');
      aportes.push({ label: 'Salud (4 %)', pct: 0.04 });
      aportes.push({ label: 'Pensión (4 %)', pct: 0.04 });
    } else {
      const ibc40 = bruto * 0.4;
      ibc = Math.min(Math.max(ibc40, smmlv), 25 * smmlv);
      if (ibc40 < smmlv) notes.push('El 40 % de los ingresos queda por debajo de 1 SMMLV; el IBC se ajustó al mínimo.');
      aportes.push({ label: 'Salud (12,5 %)', pct: 0.125 });
      aportes.push({ label: 'Pensión (16 %)', pct: 0.16 });
      if (st.arlPaga === 'yo') {
        const p = ARL[st.arlClase] ?? ARL[1];
        aportes.push({ label: `ARL riesgo ${st.arlClase} (${(p * 100).toFixed(3).replace('.', ',')} %)`, pct: p });
      }
      if (st.ccf > 0) aportes.push({ label: `Caja de compensación (${String(st.ccf * 100).replace('.', ',')} %)`, pct: st.ccf });
    }
    const fsp = fspPct(ibc, smmlv);
    if (fsp > 0) aportes.push({ label: `Fondo de Solidaridad Pensional (${String(+(fsp * 100).toFixed(1)).replace('.', ',')} %)`, pct: fsp });
    for (const a of aportes) a.amount = roundUp100(ibc * a.pct);
  }
  const aportesTotal = aportes.reduce((a, x) => a + x.amount, 0);
  const devengado = bruto + aux;

  return {
    shiftsCount: list.length,
    hours: worked / 60,
    capHours,
    vh,
    cats: Object.fromEntries(CATS.map((c) => [c, cats[c].min / 60])),
    lines,
    bruto,
    aux,
    devengado,
    ibc,
    aportes,
    aportesTotal,
    neto: devengado - aportesTotal,
    notes,
    rules: rulesFor(first),
  };
}
