/* Asistencia del personal — Pizzamore y La Fenomenal.
   Todo el control de acceso está en la base (RLS); esta pantalla solo muestra lo que la base permite. */
(() => {
  const C = window.CONFIG;
  const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  const $app = document.getElementById('app');
  const S = { perfil: null, empresas: [], empresa: null, tab: 'hoy', fecha: null };

  // ---------- utilidades ----------
  function h(tag, a, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(a || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (['checked', 'disabled', 'selected', 'hidden'].includes(k)) el[k] = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) { if (c == null || c === false) continue; el.append(c.nodeType ? c : document.createTextNode(String(c))); }
    if (tag === 'select' && a && a.value != null) el.value = a.value;
    return el;
  }
  const flat = k => k.flat(Infinity).filter(x => x != null && x !== false);
  const fill = (el, ...k) => el.replaceChildren(...flat(k));
  const add = (el, ...k) => el.append(...flat(k));
  const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
  const clp = n => new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(n || 0));
  const clp2 = n => new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n));
  const fmtMin = m => { m = Number(m || 0); const hh = Math.floor(m / 60), mm = m % 60; return (hh ? hh + ' h ' : '') + (mm || !hh ? mm + ' min' : '').trim(); };
  const fechaLarga = f => new Date(f + 'T12:00:00').toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' });
  const mesActual = () => hoy().slice(0, 7);
  const mesIni = ym => ym + '-01';
  const mesFin = ym => { const [y, m] = ym.split('-').map(Number); return ym + '-' + String(new Date(y, m, 0).getDate()).padStart(2, '0'); };
  const dm = f => String(f).slice(8, 10) + '-' + String(f).slice(5, 7);
  // Corte de sueldos (006): el periodo de cada mes lo entrega la base. Pasado el día de corte, «hoy» ya es del mes siguiente.
  const parEmpresa = () => ok(sb.from('parametros').select('*').eq('empresa_id', S.empresa.id).maybeSingle());
  const periodoDe = async ym => (await ok(sb.rpc('periodo_pago', { p_empresa: S.empresa.id, p_mes: ym + '-01' })))[0];
  const mesPago = par => { const ym = hoy().slice(0, 7), sig = primeroMesSig(ym + '-01');
    return par && Number(hoy().slice(8)) > Number(par.dia_corte) && sig >= par.primer_mes_corte ? sig.slice(0, 7) : ym; };
  const esGer = () => !!S.perfil && ['admin', 'gerente'].includes(S.perfil.rol);
  // 012: la cajera puede anotar días atrasados desde la fecha que diga la base. Sin la 012 aplicada: solo hoy.
  async function desdeCajera() { const { data, error } = await sb.rpc('desde_encargada', { p_empresa: S.empresa.id }); return !error && data ? data : hoy(); }
  const fechaCl = ts => new Date(ts).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
  // anotado desde la app un día posterior al que corresponde (las cargas por SQL no tienen autor)
  const atrasado = r => !!r.creado_por && !!r.creado_en && !r.licencia_id && fechaCl(r.creado_en) > r.fecha;
  const esDomingo = f => new Date(f + 'T12:00:00').getDay() === 0;
  // jornada legal vigente en una fecha (tabla jornada_legal, migración 003): la usa el full time
  const jornadaEn = (filas, f) => { const v = filas.filter(j => j.vigente_desde <= f).sort((a, b) => (a.vigente_desde < b.vigente_desde ? 1 : -1))[0] || filas.slice().sort((a, b) => (a.vigente_desde > b.vigente_desde ? 1 : -1))[0]; return v ? Number(v.horas) : null; };
  // fechas 'AAAA-MM-DD' sin zona horaria (migración 004)
  const masDias = (f, n) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const dmy = f => (f ? String(f).slice(8, 10) + '-' + String(f).slice(5, 7) + '-' + String(f).slice(0, 4) : '—');
  const lunesDe = f => masDias(f, -((new Date(f + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const primeroMesSig = f => { const [y, m] = f.split('-').map(Number); return (m === 12 ? (y + 1) + '-01' : y + '-' + String(m + 1).padStart(2, '0')) + '-01'; };
  // licencia: término = inicio + días otorgados − 1 (días corridos; el día de inicio cuenta)
  const terminoLicencia = (ini, dias) => masDias(ini, Number(dias) - 1);
  const num2 = n => (n == null ? '—' : Number(n).toLocaleString('es-CL', { maximumFractionDigits: 2 }));
  const ok = async p => { const r = await p; if (r.error) throw r.error; return r.data; };
  function msgErr(e) {
    const t = (e && (e.message || '')) + '';
    if (e && (e.code === '42501' || /row-level security|permission denied/i.test(t))) return 'No tienes permiso para este cambio (la encargada solo puede modificar el día de hoy en su local).';
    if (e && e.code === '23505') return 'Ese registro ya existe.';
    return 'No se pudo completar: ' + t;
  }
  function aviso(text, err) { const m = document.getElementById('msg'); if (!m) return; m.className = 'msg ' + (err ? 'err' : 'ok'); m.textContent = text || ''; m.hidden = !text; }
  async function run(fn) { try { await fn(); } catch (e) { aviso(msgErr(e), true); } }
  function rutOk(r) { // true/false si parece RUT; null si no lo parece (pasaporte, etc.)
    const m = /^(\d{1,2})\.?(\d{3})\.?(\d{3})-([\dkK])$/.exec((r || '').trim()); if (!m) return null;
    const num = m[1] + m[2] + m[3]; let s = 0, f = 2;
    for (let i = num.length - 1; i >= 0; i--) { s += f * Number(num[i]); f = f === 7 ? 2 : f + 1; }
    const x = 11 - (s % 11); const dv = x === 11 ? '0' : x === 10 ? 'K' : String(x);
    return dv === m[4].toUpperCase();
  }

  // ---------- aviso de licencia que termina (011): un día antes y el último día ----------
  const licenciasHoy = emp => ok(sb.rpc('licencias_hoy', { p_empresa: emp })).catch(() => []);
  const avisosLicencia = (lics, ger, empresa) => lics.filter(l => l.dias_restantes <= 1).map(l => h('div', { class: 'msg aviso aviso-licencia', role: 'alert' },
    h('strong', {}, `${empresa ? empresa + ': ' : ''}la licencia de ${l.nombre} termina ${l.dias_restantes === 0 ? 'HOY' : 'MAÑANA'} (${dmy(l.termino)}). `),
    'Pregúntale si sigue con licencia o vuelve a trabajar. ' + (ger ? `Si sigue, regístrala en Novedades con inicio ${dmy(masDias(l.termino, 1))}.` : 'Si sigue, avisa a Daniela para que la registre.')));

  // ---------- sesión ----------
  async function iniciar() {
    sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') { document.getElementById('imprimir')?.remove(); S.perfil = null; S.empresa = null; pantallaLogin(); } });
    const { data } = await sb.auth.getSession();
    if (!data.session) return pantallaLogin();
    await cargarPerfil();
  }
  async function cargarPerfil() {
    const { data: u } = await sb.auth.getUser();
    if (!u || !u.user) return pantallaLogin();
    const { data: p, error } = await sb.from('perfiles').select('*').eq('user_id', u.user.id).maybeSingle();
    if (error || !p) return pantallaSinPerfil(error);
    S.perfil = p; S.fecha = hoy(); S.tab = p.rol === 'encargada' ? 'hoy' : 'novedades';
    S.empresas = await ok(sb.from('empresas').select('*').order('id'));
    if (p.rol === 'encargada') S.empresa = S.empresas.find(e => e.id === p.empresa_id) || null;
    else { const g = sessionStorage.getItem('emp'); S.empresa = S.empresas.find(e => String(e.id) === g) || null; }
    mostrar();
  }
  function salir() { sessionStorage.removeItem('emp'); sb.auth.signOut(); }

  function pantallaLogin(msg) {
    document.body.className = '';
    const u = h('input', { id: 'u', autocomplete: 'username', autocapitalize: 'none', autocorrect: 'off', required: true });
    const p = h('input', { id: 'p', type: 'password', autocomplete: 'current-password', required: true });
    const err = h('div', { class: 'msg err', hidden: !msg, id: 'msg' }, msg || '');
    const btn = h('button', { class: 'btn', type: 'submit' }, 'Entrar');
    const f = h('form', { class: 'login', onsubmit: async ev => {
      ev.preventDefault(); btn.disabled = true; err.hidden = true;
      let user = u.value.trim().toLowerCase(); if (!user.includes('@')) user += '@' + C.DOMINIO_INTERNO;
      const { error } = await sb.auth.signInWithPassword({ email: user, password: p.value });
      btn.disabled = false;
      if (error) { err.hidden = false; err.textContent = 'Usuario o clave incorrectos.'; return; }
      sessionStorage.removeItem('emp'); await cargarPerfil();
    } },
      h('h1', { style: 'font-size:1.4rem;margin:0 0 4px' }, 'Asistencia del personal'),
      h('p', { class: 'muted' }, 'Pizzamore · La Fenomenal'), err,
      h('div', { class: 'field' }, h('label', { for: 'u' }, 'Usuario o correo'), u),
      h('div', { class: 'field' }, h('label', { for: 'p' }, 'Clave'), p), btn);
    fill($app, f);
  }
  function pantallaSinPerfil(error) {
    fill($app, h('div', { class: 'login' }, h('h1', { style: 'font-size:1.2rem' }, 'Tu usuario aún no tiene un rol asignado'),
      h('p', { class: 'muted' }, 'Pide al administrador que lo active.' + (error ? ' (' + error.message + ')' : '')),
      h('button', { class: 'btn sec', onclick: salir }, 'Salir')));
  }
  function pantallaElegirEmpresa() {
    document.body.className = '';
    const avisos = h('div');
    Promise.all(S.empresas.map(async e => avisosLicencia(await licenciasHoy(e.id), true, e.nombre))).then(a => fill(avisos, a));
    fill($app, h('div', { class: 'login' },
      h('h1', { style: 'font-size:1.3rem' }, 'Hola, ' + S.perfil.nombre), avisos, h('p', { class: 'muted' }, '¿Con qué empresa quieres trabajar?'),
      S.empresas.map(e => h('button', { class: 'empresa-btn', onclick: () => { S.empresa = e; sessionStorage.setItem('emp', String(e.id)); S.tab = 'novedades'; mostrar(); } }, e.nombre)),
      h('button', { class: 'btn sec', onclick: salir }, 'Salir')));
  }

  // ---------- estructura ----------
  const TABS_ENC = [['hoy', 'Hoy'], ['consumos', 'Consumos']];
  // Gerencia entra a «Novedades» (panel de la 004); la encargada no la tiene (la base tampoco se la entrega).
  const TABS_GER = [['novedades', 'Novedades'], ['hoy', 'Hoy'], ['consumos', 'Consumos'], ['equipo', 'Equipo'], ['resumen', 'Resumen'], ['cierre', 'Cierre']];
  function mostrar() {
    if (!S.perfil) return pantallaLogin();
    if (esGer() && !S.empresa) return pantallaElegirEmpresa();
    if (!S.empresa) return pantallaSinPerfil({ message: 'sin empresa asignada' });
    document.body.className = 'emp-' + S.empresa.id;
    const tabs = esGer() ? TABS_GER : TABS_ENC;
    const box = h('div', { id: 'box' });
    fill($app, 
      h('header', { class: 'top' }, h('h1', {}, S.empresa.nombre),
        esGer() && h('button', { onclick: () => { S.empresa = null; sessionStorage.removeItem('emp'); mostrar(); } }, 'Cambiar empresa'),
        h('button', { onclick: salir }, 'Salir')),
      h('main', {}, h('div', { id: 'msg', class: 'msg', hidden: true, role: 'status' }), box),
      h('nav', { class: 'nav' }, tabs.map(([k, t]) => h('button', { 'aria-current': S.tab === k ? 'page' : null, onclick: () => { S.tab = k; mostrar(); } }, t))));
    if (!tabs.some(([k]) => k === S.tab)) S.tab = tabs[0][0];
    ({ novedades: vistaNovedades, hoy: vistaHoy, consumos: vistaConsumos, equipo: vistaEquipo, resumen: vistaResumen, cierre: vistaCierre })[S.tab](box);
  }

  // ---------- NOVEDADES (solo gerencia, migración 004): panel al entrar + licencias + vacaciones ----------
  const CLASE_AVISO = { vencido: 'bad', aviso_7: 'bad', aviso_30: 'warn', sin_fecha: 'warn' };
  const ETQ_AVISO = { vencido: 'vencido', aviso_7: 'aviso 7 días', aviso_30: 'aviso 30 días', sin_fecha: 'sin fecha' };
  const txtAviso = c => c.aviso === 'vencido' ? `Venció el ${dmy(c.vence)} y no hay renovación registrada.`
    : c.aviso === 'sin_fecha' ? 'Plazo fijo sin fecha de término cargada.'
    : c.dias_restantes === 0 ? `Vence HOY (${dmy(c.vence)}).` : `Vence en ${c.dias_restantes} día${c.dias_restantes === 1 ? '' : 's'}, el ${dmy(c.vence)}.`;
  const semaforo = v => v.semaforo == null ? h('span', { class: 'badge' }, 'sin saldo cargado')
    : h('span', { class: 'badge sem-' + v.semaforo, title: v.semaforo }, `${num2(v.saldo)} días`);
  const listaHoras = (arr, semana) => arr.length
    ? arr.map(x => h('div', { class: 'row item' }, h('span', { class: 'grow' }, x.nombre), h('strong', {}, fmtMin(x.minutos)),
        semana && x.pendientes > 0 && h('span', { class: 'badge warn' }, fmtMin(x.pendientes) + ' por aprobar')))
    : h('p', { class: 'muted' }, 'Sin horas extra.');
  async function vistaNovedades(box) {
    const zona = h('div', { id: 'zona-form' }); const cuerpo = h('div');
    add(box, h('h2', {}, 'Novedades · ' + fechaLarga(hoy())), zona, cuerpo);
    let trab = [], par = null;
    const sab = () => !!(par && par.vac_sabado_habil);
    const regla = () => (sab() ? 'lunes a sábado' : 'lunes a viernes') + ', sin feriados';
    const cerrar = () => fill(zona);
    const selPersona = id => h('select', { id }, h('option', { value: '' }, 'Elegir persona…'), trab.map(t => h('option', { value: t.id }, t.nombre)));
    async function cargar() {
      const [pn, tr, pa, lh, pq, vh] = await Promise.all([
        ok(sb.rpc('panel_novedades', { p_empresa: S.empresa.id })),
        ok(sb.from('trabajadores').select('id,nombre').eq('empresa_id', S.empresa.id).eq('activo', true).order('nombre')),
        ok(sb.from('parametros').select('*').eq('empresa_id', S.empresa.id).maybeSingle()),
        licenciasHoy(S.empresa.id),
        ok(sb.rpc('listar_preguntas', { p_empresa: S.empresa.id })).catch(() => null),    // 015 (sin la 015 aplicada: no se muestra)
        ok(sb.rpc('vacaciones_hoy', { p_empresa: S.empresa.id })).catch(() => null)]);    // 021 (sin la 021 aplicada: no se muestra)
      trab = tr; par = pa;
      const a1 = par ? par.aviso_plazo_dias_1 : 30, a2 = par ? par.aviso_plazo_dias_2 : 7;
      fill(cuerpo, avisosLicencia(lh, true), bloquePreguntas(pq),
        h('div', { class: 'card', id: 'b-licencias' },
          h('div', { class: 'row' }, h('h3', { class: 'grow' }, `Licencias vigentes (${pn.licencias.length})`), h('button', { class: 'btn sm', onclick: formLicencia }, 'Registrar licencia')),
          pn.licencias.length ? pn.licencias.map(l => h('div', { class: 'item' }, h('strong', {}, l.nombre),
            h('div', { class: 'muted' }, `desde ${dmy(l.inicio)} · ${l.dias} días · termina el ${dmy(l.termino)} (${l.dias_restantes === 0 ? 'hoy es el último día' : 'quedan ' + l.dias_restantes + ' días'})`),
            l.hasta_con_extensiones && l.hasta_con_extensiones > l.termino && h('div', { class: 'muted' }, `sigue con extensión hasta el ${dmy(l.hasta_con_extensiones)}`)))
            : h('p', { class: 'muted' }, 'Nadie con licencia hoy.')),
        bloqueVacacionesHoy(vh, pn.fecha),
        h('div', { class: 'card', id: 'b-contratos' }, h('h3', {}, `Contratos a plazo fijo (${pn.contratos.length})`),
          pn.contratos.length ? pn.contratos.map(c => h('div', { class: 'item' },
            h('div', { class: 'row' }, h('strong', { class: 'grow' }, c.nombre), h('span', { class: 'badge ' + CLASE_AVISO[c.aviso] }, ETQ_AVISO[c.aviso])),
            h('div', { class: 'muted' }, txtAviso(c)),
            c.n_renovaciones > 0 && h('div', { class: 'muted' }, `Renovado ${c.n_renovaciones} ${c.n_renovaciones === 1 ? 'vez' : 'veces'}: ` + c.historial.map(r => 'hasta ' + dmy(r.hasta)).join(', ') + '.')))
            : h('p', { class: 'muted' }, `Ningún plazo fijo vence en los próximos ${a1} días.`),
          h('p', { class: 'muted' }, `Avisa a ${a1} y a ${a2} días. Para renovar: Equipo → la persona → Renovar plazo.`)),
        h('div', { class: 'card', id: 'b-horas' }, h('h3', {}, 'Horas extra'),
          h('h4', {}, `Ayer (${dmy(masDias(pn.fecha, -1))})`), listaHoras(pn.horas_extra_ayer, false),
          h('h4', {}, `Esta semana (desde el lunes ${dmy(lunesDe(pn.fecha))})`), listaHoras(pn.horas_extra_semana, true)),
        h('div', { class: 'card', id: 'b-vacaciones' },
          h('h3', {}, 'Vacaciones acumuladas'),
          h('div', { class: 'row', style: 'margin:8px 0' }, h('button', { class: 'btn sm', onclick: formVacaciones }, 'Asignar vacaciones'), h('button', { class: 'btn sm sec', onclick: formSinGoce }, 'Permiso sin goce'), h('button', { class: 'btn sm sec', onclick: verSaldos }, 'Ver saldos')),
          pn.vacaciones.length ? pn.vacaciones.map(v => h('div', { class: 'item' }, h('div', { class: 'row' }, h('strong', { class: 'grow' }, v.nombre), semaforo(v)),
            h('div', { class: 'muted' }, `próximo aniversario ${dmy(v.proximo_aniversario)}` + (Number(v.dias_a_tomar_antes) > 0 ? ` · debe tomar ${num2(v.dias_a_tomar_antes)} días antes para no pasar el límite de ${num2(v.limite)}` : ''))))
            : h('p', { class: 'muted' }, `Nadie con ${par ? num2(par.vac_umbral_amarillo) : 20} días o más.`),
          pn.vacaciones_sin_carga > 0 && h('p', { class: 'msg', id: 'sin-carga' }, `${pn.vacaciones_sin_carga} persona(s) sin saldo inicial cargado (falta la planilla de vacaciones).`),
          h('p', { class: 'muted' }, `Amarillo desde ${par ? num2(par.vac_umbral_amarillo) : 20} días, rojo desde ${par ? num2(par.vac_umbral_rojo) : 30}. Se descuenta de ${regla()}.`)));
    }
    // 021: quién está de vacaciones HOY (con el contador de días hábiles que le quedan, como las licencias) y quién empieza en 7 días.
    // Los días los cuenta la base (vacaciones_hoy) con la misma regla con que se descontaron del saldo. Quien hoy además tiene
    // licencia o permiso sin goce no se cuenta aquí (ya sale en Licencias vigentes): se nombra aparte.
    function bloqueVacacionesHoy(lista, fecha) {
      if (!lista) return null;
      const curso = lista.filter(v => v.estado === 'en_curso'), prox = lista.filter(v => v.estado === 'proxima');
      const deVac = curso.filter(v => !v.tambien_hoy), otras = curso.filter(v => v.tambien_hoy);
      const hab = n => `${n} día${n === 1 ? '' : 's'} hábil${n === 1 ? '' : 'es'}`;
      const quedan = v => v.termino === fecha ? 'hoy es el último día' : `${v.dias_restantes === 1 ? 'le queda' : 'le quedan'} ${hab(v.dias_restantes)} sin contar hoy`;
      const saldoV = v => v.semaforo == null ? null : h('span', { class: 'badge sem-' + v.semaforo, title: 'saldo de vacaciones' }, `saldo ${num2(v.saldo)}`);
      return h('div', { class: 'card', id: 'b-vac-hoy' },
        h('h3', {}, `De vacaciones hoy (${deVac.length})`),
        deVac.length ? deVac.map(v => h('div', { class: 'item vac-hoy', 'data-tid': v.trabajador_id }, h('div', { class: 'row' }, h('strong', { class: 'grow' }, v.nombre), saldoV(v)),
          h('div', { class: 'muted' }, `desde ${dmy(v.inicio)} · ${hab(v.dias_habiles)} · hasta el ${dmy(v.termino)} (${quedan(v)})`)))
          : h('p', { class: 'muted' }, 'Nadie de vacaciones hoy.'),
        otras.length > 0 && h('p', { class: 'muted', id: 'vac-con-otra' }, 'Con vacaciones asignadas hoy, pero no se cuentan aquí: ' +
          otras.map(v => `${v.nombre} (hoy tiene ${v.tambien_hoy}${v.tambien_hoy === 'licencia' ? ', sale en Licencias vigentes' : ''})`).join('; ') + '.'),
        h('h4', {}, `Próximas vacaciones, 7 días (${prox.length})`),
        prox.length ? prox.map(v => h('div', { class: 'item vac-prox', 'data-tid': v.trabajador_id }, h('div', { class: 'row' }, h('strong', { class: 'grow' }, v.nombre), saldoV(v)),
          h('div', { class: 'muted' }, `${v.dias_para_empezar === 1 ? 'empieza mañana' : 'empieza en ' + v.dias_para_empezar + ' días'}, el ${dmy(v.inicio)} · hasta el ${dmy(v.termino)} · ${hab(v.dias_habiles)}`)))
          : h('p', { class: 'muted' }, 'Nadie empieza vacaciones en los próximos 7 días.'),
        h('p', { class: 'muted' }, `Días hábiles (${regla()}): la misma cuenta con que se descuentan del saldo; sábados, domingos y feriados no bajan el contador. Saldo = el de «Ver saldos»: ya tiene descontadas todas las vacaciones asignadas, también estas.`));
    }
    // 015: preguntas para la gerencia (opciones cerradas a/b/c y una nota). Respondida: sale de pendientes y queda en el historial.
    function bloquePreguntas(lista) {
      if (!lista || !lista.length) return null;
      const abiertas = lista.filter(p => p.estado === 'abierta'), resp = lista.filter(p => p.estado !== 'abierta');
      return h('div', { class: 'card', id: 'b-preguntas' },
        h('h3', {}, `Preguntas pendientes (${abiertas.length})`),
        abiertas.length ? abiertas.map(preguntaAbierta) : h('p', { class: 'muted' }, 'No hay preguntas pendientes.'),
        resp.length > 0 && h('details', { id: 'preguntas-respondidas' }, h('summary', { style: 'min-height:40px;cursor:pointer' }, `Respondidas (${resp.length})`),
          resp.map(p => h('div', { class: 'item pregunta-resp' }, h('div', {}, p.texto), h('div', {}, h('strong', {}, p.respuesta)),
            p.nota && h('div', { class: 'muted' }, 'Nota: ' + p.nota),
            h('div', { class: 'muted' }, `Respondió ${p.respondida_por_nombre || '—'} el ${dmy(fechaCl(p.respondida_en))}`)))));
    }
    function preguntaAbierta(p) {
      const opciones = p.opciones || []; let elegida = null;
      const nota = h('input', { type: 'text', maxlength: 1000, placeholder: opciones.length ? 'Nota (opcional)' : 'Respuesta', 'aria-label': opciones.length ? 'Nota de la respuesta' : 'Respuesta' });
      const btn = h('button', { class: 'btn sm', disabled: opciones.length > 0 }, 'Responder');
      const ops = opciones.map(o => h('button', { type: 'button', class: 'chip opcion', 'aria-pressed': 'false', 'data-clave': o.clave,
        onclick: () => { elegida = o.clave; ops.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.clave === o.clave))); btn.disabled = false; } }, `${o.clave}) ${o.texto}`));
      btn.addEventListener('click', () => {
        const r = opciones.length ? elegida : nota.value.trim();
        if (!r) return aviso(opciones.length ? 'Elige una de las opciones.' : 'Escribe la respuesta.', true);
        btn.disabled = true;
        run(async () => {
          try {
            const q = await ok(sb.rpc('responder_pregunta', { p_id: p.id, p_respuesta: r, p_nota: opciones.length ? nota.value.trim() || null : null }));
            aviso('Respuesta guardada: ' + ([].concat(q)[0]?.respuesta || r) + '.', false); await cargar();
          } finally { btn.disabled = false; }
        });
      });
      return h('div', { class: 'item pregunta', 'data-pregunta': p.id }, h('p', { style: 'margin:0 0 4px' }, h('strong', {}, p.texto)),
        ops.length > 0 && h('div', { class: 'chips' }, ops), h('div', { class: 'field', style: 'margin-top:8px' }, nota), btn);
    }
    function formLicencia() {
      const sel = selPersona('lp');
      const ini = h('input', { id: 'li', type: 'date', value: hoy() });
      const dias = h('input', { id: 'ld', type: 'number', inputmode: 'numeric', min: 1, max: 366, step: 1, placeholder: 'Días otorgados' });
      const folio = h('input', { id: 'lf', type: 'text', maxlength: 40, placeholder: 'N.º de licencia (opcional)' });
      const fin = h('p', { id: 'lic-termino', class: 'msg' }, 'Anota el inicio y los días otorgados.');
      const calc = () => { const n = Number(dias.value);
        fin.textContent = ini.value && Number.isInteger(n) && n >= 1 && n <= 366
          ? `Termina el ${fechaLarga(terminoLicencia(ini.value, n))} (${dmy(terminoLicencia(ini.value, n))}): ${n} días corridos contando el ${dmy(ini.value)}.`
          : 'Anota el inicio y los días otorgados.'; };
      ini.addEventListener('input', calc); dias.addEventListener('input', calc);
      const btn = h('button', { class: 'btn', type: 'submit' }, 'Guardar licencia');
      fill(zona, h('form', { class: 'card', id: 'form-licencia', novalidate: true, onsubmit: ev => {
        ev.preventDefault(); const n = Number(dias.value);
        if (!sel.value) return aviso('Elige a la persona.', true);
        if (!ini.value) return aviso('Falta la fecha de inicio.', true);
        if (!Number.isInteger(n) || n < 1 || n > 366) return aviso('Días otorgados: un número entero entre 1 y 366.', true);
        btn.disabled = true;
        run(async () => {
          await ok(sb.from('licencias').insert({ trabajador_id: sel.value, inicio: ini.value, dias: n, folio: folio.value.trim() || null }));
          aviso(`Licencia guardada: ${n} día${n === 1 ? '' : 's'} marcado${n === 1 ? '' : 's'} como licencia; termina el ${dmy(terminoLicencia(ini.value, n))}.`, false); cerrar(); await cargar();
        }).finally(() => { btn.disabled = false; });
      } }, h('h3', {}, 'Registrar licencia'),
        h('p', { class: 'muted' }, 'Inicio + días otorgados (días corridos). Al guardar, todos esos días quedan marcados como licencia (reemplaza Asistió o Ausente) y se avisa un día antes del término. Una extensión es otra licencia que empieza el día siguiente. Revisa bien: desde la app no se puede cambiar ni borrar.'),
        h('div', { class: 'field' }, h('label', { for: 'lp' }, 'Persona *'), sel), h('div', { class: 'field' }, h('label', { for: 'li' }, 'Inicio *'), ini),
        h('div', { class: 'field' }, h('label', { for: 'ld' }, 'Días otorgados *'), dias), h('div', { class: 'field' }, h('label', { for: 'lf' }, 'Folio'), folio), fin,
        h('div', { class: 'row' }, btn, h('button', { class: 'btn sec', type: 'button', onclick: cerrar }, 'Cancelar'))));
      sel.focus();
    }
    // Permiso sin goce de sueldo (migración 014): días corridos, descuentan como ausencia, no tocan el saldo de vacaciones.
    function formSinGoce() {
      const sel = selPersona('sp');
      const ini = h('input', { id: 'si', type: 'date', value: hoy() });
      const fin = h('input', { id: 'st', type: 'date' });
      const nota = h('input', { id: 'sn', type: 'text', maxlength: 120, placeholder: 'Motivo (opcional)' });
      const res = h('p', { id: 'sg-calculo', class: 'msg' }, 'Anota el primer y el último día sin goce.');
      const calc = () => {
        if (!ini.value || !fin.value) { res.textContent = 'Anota el primer y el último día sin goce.'; return; }
        const n = Math.round((Date.parse(fin.value) - Date.parse(ini.value)) / 86400000) + 1;
        res.textContent = n >= 1 ? `${n} días corridos sin sueldo (del ${dmy(ini.value)} al ${dmy(fin.value)}). No descuenta saldo de vacaciones.` : 'El último día es anterior al primero.';
      };
      ini.addEventListener('input', calc); fin.addEventListener('input', calc);
      const btn = h('button', { class: 'btn', type: 'submit' }, 'Guardar permiso sin goce');
      fill(zona, h('form', { class: 'card', id: 'form-sin-goce', novalidate: true, onsubmit: ev => {
        ev.preventDefault();
        if (!sel.value) return aviso('Elige a la persona.', true);
        if (!ini.value || !fin.value) return aviso('Faltan las fechas.', true);
        if (fin.value < ini.value) return aviso('El último día es anterior al primero.', true);
        btn.disabled = true;
        run(async () => {
          await ok(sb.from('permisos_sin_goce').insert({ trabajador_id: sel.value, inicio: ini.value, termino: fin.value, nota: nota.value.trim() || null }));
          aviso(`Permiso sin goce guardado: del ${dmy(ini.value)} al ${dmy(fin.value)}. Esos días quedan como ausencia y se descuentan del sueldo.`, false); cerrar(); await cargar();
        }).finally(() => { btn.disabled = false; });
      } }, h('h3', {}, 'Permiso sin goce de sueldo'),
        h('p', { class: 'muted' }, 'Días corridos. Al guardar, todos esos días quedan como ausencia (reemplaza Asistió) y se descuentan del sueldo, igual que una ausencia. No descuenta saldo de vacaciones. No se puede cruzar con vacaciones asignadas, licencias ni otro permiso: parte el día siguiente al término de las vacaciones. Revisa bien: desde la app no se puede cambiar ni borrar.'),
        h('div', { class: 'field' }, h('label', { for: 'sp' }, 'Persona *'), sel), h('div', { class: 'field' }, h('label', { for: 'si' }, 'Primer día *'), ini),
        h('div', { class: 'field' }, h('label', { for: 'st' }, 'Último día *'), fin), h('div', { class: 'field' }, h('label', { for: 'sn' }, 'Motivo'), nota), res,
        h('div', { class: 'row' }, btn, h('button', { class: 'btn sec', type: 'button', onclick: cerrar }, 'Cancelar'))));
      sel.focus();
    }
    function formVacaciones() {
      const sel = selPersona('vp');
      const ini = h('input', { id: 'vi', type: 'date', min: masDias(hoy(), -60) }); const fin = h('input', { id: 'vt', type: 'date' });
      const res = h('div', { id: 'vac-calculo', class: 'msg' }, 'Elige persona, inicio y término.');
      const btn = h('button', { class: 'btn', type: 'submit', disabled: true }, 'Asignar vacaciones');
      let okSim = false, seq = 0;
      async function simular() {
        okSim = false; btn.disabled = true; const my = ++seq;
        if (!sel.value || !ini.value || !fin.value) { res.className = 'msg'; res.textContent = 'Elige persona, inicio y término.'; return; }
        try {
          const r = (await ok(sb.rpc('simular_vacaciones', { p_trabajador: sel.value, p_inicio: ini.value, p_termino: fin.value })))[0];
          if (my !== seq) return;
          if (r.problema) { res.className = 'msg err'; res.textContent = 'No se puede: ' + r.problema + (r.dias_habiles != null ? ` (descontaría ${r.dias_habiles} días hábiles; saldo ${num2(r.saldo_antes)})` : '') + '.'; return; }
          res.className = 'msg ok';
          res.textContent = `Descuenta ${r.dias_habiles} días hábiles (${regla()}). Saldo: ${num2(r.saldo_antes)} → ${num2(r.saldo_despues)} días.`;
          okSim = true; btn.disabled = false;
        } catch (e) { if (my === seq) { res.className = 'msg err'; res.textContent = msgErr(e); } }
      }
      [sel, ini, fin].forEach(x => x.addEventListener('change', simular));
      fill(zona, h('form', { class: 'card', id: 'form-vacaciones', novalidate: true, onsubmit: ev => {
        ev.preventDefault(); if (!okSim) return aviso('Revisa el cálculo antes de asignar.', true);
        btn.disabled = true; const txt = res.textContent;
        run(async () => {
          await ok(sb.from('vacaciones').insert({ trabajador_id: sel.value, inicio: ini.value, termino: fin.value }));
          aviso('Vacaciones asignadas. ' + txt, false); cerrar(); await cargar();
        }).finally(() => { btn.disabled = !okSim; });
      } }, h('h3', {}, 'Asignar vacaciones'),
        h('p', { class: 'muted' }, `Solo gerencia. Se descuentan días hábiles (${regla()}).`),
        h('div', { class: 'field' }, h('label', { for: 'vp' }, 'Persona *'), sel), h('div', { class: 'field' }, h('label', { for: 'vi' }, 'Primer día de vacaciones *'), ini),
        h('div', { class: 'field' }, h('label', { for: 'vt' }, 'Último día de vacaciones *'), fin), res,
        h('div', { class: 'row' }, btn, h('button', { class: 'btn sec', type: 'button', onclick: cerrar }, 'Cancelar'))));
      sel.focus();
    }
    async function verSaldos() {
      await run(async () => {
        const rows = await ok(sb.rpc('saldo_vacaciones', { p_empresa: S.empresa.id }));
        const cortes = [...new Set(rows.filter(v => v.fecha_corte).map(v => dmy(v.fecha_corte)))];
        fill(zona, h('div', { class: 'card', id: 'saldos' },
          h('div', { class: 'row' }, h('h3', { class: 'grow' }, `Saldos de vacaciones (${rows.length})`), h('button', { class: 'btn sm sec', onclick: cerrar }, 'Cerrar')),
          h('div', { class: 'scroll' }, h('table', {},
            h('thead', {}, h('tr', {}, ['Persona', 'Saldo', 'Ingreso', 'Próx. aniversario', 'Al aniversario', 'Tomar antes', 'Asignados por tomar'].map(x => h('th', {}, x)))),
            h('tbody', {}, rows.map(v => h('tr', {}, h('td', {}, v.nombre, ' ', h('button', { class: 'btn sm sec', type: 'button', onclick: () => verHistorial(v) }, 'Historial')), h('td', {}, semaforo(v)), h('td', {}, dmy(v.fecha_ingreso)), h('td', {}, dmy(v.proximo_aniversario)),
              h('td', {}, num2(v.saldo_al_aniversario)), h('td', {}, Number(v.dias_a_tomar_antes) > 0 ? num2(v.dias_a_tomar_antes) : '—'),
              h('td', {}, v.tiene_carga ? String(v.dias_por_tomar) : '—')))))),
          h('p', { class: 'muted' }, `Saldo = días de la planilla${cortes.length ? ' (al ' + cortes.join(', ') + ')' : ''} + ${par ? num2(par.vac_dias_por_mes) : '1,25'} al mes, proporcional por día, − vacaciones asignadas (${regla()}). Límite ${par ? num2(par.vac_limite_dias) : 30} días: por confirmar con el contador.`)));
      });
    }
    // Historial de vacaciones de una persona (migración 013): comprobantes (informativos) + asignadas desde la plataforma.
    async function verHistorial(v) {
      await run(async () => {
        const rows = await ok(sb.rpc('historial_vacaciones', { p_trabajador: v.trabajador_id }));
        const ESTADO = { tomadas: 'Tomadas', 'en curso': 'En curso', 'por tomar': 'Por tomar' };
        const tomados = rows.filter(x => x.estado === 'tomadas' && x.origen !== 'sin_goce').reduce((a, x) => a + Number(x.dias_habiles || 0), 0);
        fill(zona, h('div', { class: 'card', id: 'historial' },
          h('div', { class: 'row' }, h('h3', { class: 'grow' }, `Historial de vacaciones: ${v.nombre}`), h('button', { class: 'btn sm sec', onclick: verSaldos }, 'Volver a saldos')),
          rows.length
            ? h('div', {}, ...rows.map(x => h('div', { class: 'item' },
              h('div', { class: 'row' }, h('strong', { class: 'grow' }, `${dmy(x.inicio)} → ${dmy(x.termino)}`), h('span', { class: 'badge' }, ESTADO[x.estado] || x.estado)),
              h('div', {}, (x.origen === 'sin_goce' ? `${num2(x.dias_habiles)} días corridos sin sueldo` : `${num2(x.dias_habiles)} días hábiles`) + (x.saldo_despues == null ? '' : ` · saldo según comprobante: ${num2(x.saldo_despues)}`)),
              h('div', { class: 'muted' }, x.origen === 'plataforma' ? 'Asignada en la plataforma' : x.origen === 'sin_goce' ? 'Sin goce de sueldo (se descuenta del sueldo, no del saldo)' : 'Comprobante (solo informativo)', x.comprobante ? ` · ${x.comprobante}` : ''))))
            : h('p', { class: 'muted' }, 'Sin vacaciones registradas todavía.'),
          rows.length > 0 && h('p', { class: 'muted' }, `Tomadas: ${num2(tomados)} días hábiles en ${rows.filter(x => x.estado === 'tomadas' && x.origen !== 'sin_goce').length} periodo(s). Los permisos sin goce no cuentan como vacaciones.`),
          h('p', { class: 'muted' }, 'Historial PARCIAL: solo lo que tiene comprobante o se asignó desde esta plataforma. Los comprobantes son informativos y no cambian el saldo (el saldo parte de la planilla de Daniela).')));
      });
    }
    await run(cargar);
  }

  // ---------- HOY: asistencia del día ----------
  const EXCL = ['asistencia', 'ausencia', 'licencia', 'libre'];   // estado del día: uno solo (020: «Libre» cuenta como marcado)
  // 020: «Libre» no convive con horas extra, turno ni feriado del mismo día (la base también lo rechaza)
  const NO_CON_LIBRE = { hora_extra: 'hora extra', turno_extra: 'turno extra', feriado: 'horas de feriado' };
  async function vistaHoy(box) {
    const ger = esGer(); let desde = null;
    if (!ger) { try { desde = await desdeCajera(); } catch (e) { desde = hoy(); } }
    // cajera: S.fechaEnc vacío = hoy (aunque la app quede abierta de un día para otro)
    const fecha = ger ? S.fecha : (S.fechaEnc && S.fechaEnc >= desde && S.fechaEnc < hoy() ? S.fechaEnc : hoy());
    const elegir = v => {
      if (v && !ger && (v < desde || v > hoy())) aviso(`Solo puedes anotar desde el ${dmy(desde)} hasta hoy.`, true);
      if (ger) S.fecha = v || hoy(); else S.fechaEnc = v && v >= desde && v < hoy() ? v : null;
      mostrar();
    };
    const lista = h('div');
    add(box, 
      !ger && h('h2', {}, (fecha === hoy() ? 'Hoy, ' : '') + fechaLarga(fecha)),
      (ger || desde < hoy()) && h('div', { class: 'field' }, h('label', { for: 'f' }, 'Fecha'), h('input', { id: 'f', type: 'date', value: fecha, min: ger ? null : desde, max: hoy(), onchange: e => elegir(e.target.value) })),
      !ger && fecha !== hoy() && h('p', { class: 'msg err', id: 'aviso-atrasado' }, `Ojo: estás anotando el ${fechaLarga(fecha)}, no hoy.`),
      esDomingo(fecha) && h('p', { class: 'msg', id: 'aviso-domingo' }, 'Domingo: cada «Asistió» de este día paga el recargo de domingo automáticamente (no hay que aprobarlo). El part time no lleva recargo. «Libre» no paga recargo.'),
      lista);
    let edit = null, trab = [], regs = [], montos = [], vts = [], lics = [];
    async function cargar() {
      [trab, regs] = await Promise.all([
        ok(sb.from('trabajadores').select('*').eq('empresa_id', S.empresa.id).eq('activo', true).order('nombre')),
        ok(sb.from('registros').select('*').eq('empresa_id', S.empresa.id).eq('fecha', fecha))]);
      lics = fecha === hoy() ? await licenciasHoy(S.empresa.id) : [];
      if (esGer()) {
        const ids = regs.filter(r => r.criterio === 'turno_extra').map(r => r.id);
        [montos, vts] = await Promise.all([ids.length ? ok(sb.from('montos_turno').select('*').in('registro_id', ids)) : [],
          ok(sb.from('valores_turno').select('*').eq('empresa_id', S.empresa.id).order('vigente_desde', { ascending: false }))]);
      }
      pintar();
    }
    const get = (tid, c) => regs.find(r => r.trabajador_id === tid && r.criterio === c);
    async function quitar(tid, c) {
      const del = await ok(sb.from('registros').delete().eq('trabajador_id', tid).eq('fecha', fecha).eq('criterio', c).select());
      if (!del || !del.length) throw new Error('No se pudo quitar el registro (¿el día ya no se puede corregir?)');
    }
    function marcar(tid, c, on, min) {
      if (on && c === 'libre') { const o = Object.keys(NO_CON_LIBRE).find(k => get(tid, k)); if (o) return aviso(`Ese día ya tiene ${NO_CON_LIBRE[o]} anotado: quítalo antes de marcar «Libre».`, true); }
      if (on && NO_CON_LIBRE[c] && get(tid, 'libre')) return aviso(`Ese día está marcado como «Libre»: quita «Libre» antes de anotar ${NO_CON_LIBRE[c]}.`, true);
      return run(async () => {
        aviso('');
        if (on && c === 'libre') {
          // 020: cambia «Asistió»/«Ausente» por «Libre» en UN paso (si la base no marca el libre, no se borra nada)
          const d = await ok(sb.rpc('marcar_libre', { p_trabajador: tid, p_fecha: fecha }));
          const r = Array.isArray(d) ? d[0] : d;
          if (!r || r.criterio !== 'libre') throw new Error('la base no devolvió el día libre (no se marcó)');
        } else if (on) {
          if (EXCL.includes(c)) for (const o of EXCL.filter(x => x !== c)) if (get(tid, o)) await quitar(tid, o);
          await ok(sb.from('registros').upsert({ trabajador_id: tid, fecha, criterio: c, minutos: min || 0 }, { onConflict: 'trabajador_id,fecha,criterio' }));
          // 022: el feriado se anota con la hora extra incluida; el Resumen resta la extra del mismo día (no se cuenta dos veces)
          { const ex = get(tid, 'hora_extra'), fe = get(tid, 'feriado'), fer = c === 'feriado' ? min : fe && fe.minutos, ext = c === 'hora_extra' ? min : ex && ex.minutos;
            if (fer > 0 && ext > 0 && !(c === 'feriado' && ex && ex.aprobado === false))
              aviso(ext > fer ? `La hora extra (${fmtMin(ext).trim()}) es mayor que el feriado (${fmtMin(fer).trim()}): el Resumen contará ${fmtMin(0)} de feriado y ${fmtMin(ext).trim()} de extra. Revisa que el feriado incluya la hora extra.`
                : `Feriado ${fmtMin(fer).trim()} incluye ${fmtMin(ext).trim()} de hora extra: el Resumen contará ${fmtMin(fer - ext).trim()} de feriado y ${fmtMin(ext).trim()} de extra.`, false); }
          if (c === 'hora_extra' && min > 120) aviso('Más de 2 horas extra en un día: revisa que sea correcto.', true);
        } else await quitar(tid, c);
        edit = null; await cargar();
      });
    }
    function editor(t, c) {
      const cur = get(t.id, c); const m = cur ? cur.minutos : 0;
      const hh = h('input', { type: 'number', min: 0, max: 16, value: Math.floor(m / 60), 'aria-label': 'Horas' });
      const mm = h('input', { type: 'number', min: 0, max: 59, step: 5, value: m % 60, 'aria-label': 'Minutos' });
      const ed = h('div', { class: 'inline' }, hh, 'h', mm, 'min',
        h('button', { class: 'btn sm', onclick: () => {
          const tot = Number(hh.value || 0) * 60 + Number(mm.value || 0);
          if (!(tot > 0) || tot > 16 * 60) return aviso('Ingresa un tiempo mayor que 0 y de hasta 16 horas.', true);
          marcar(t.id, c, true, tot);
        } }, 'Guardar'),
        cur && h('button', { class: 'btn sm sec', onclick: () => marcar(t.id, c, false) }, 'Quitar'));
      // 022: recordatorio al anotar horas de feriado
      return c === 'feriado' ? h('div', {}, ed, h('p', { class: 'muted', id: 'ayuda-feriado' }, 'Anota todas las horas trabajadas ese feriado, incluida la hora extra: el Resumen resta la hora extra del mismo día y la paga como extra (no se cuenta dos veces).')) : ed;
    }
    // Monto propio de un turno (006): vacío = valor habitual de la empresa. La encargada no ve nada de esto.
    function montoTurno(t) {
      const r = get(t.id, 'turno_extra'); if (!esGer() || !r) return null;
      const m = montos.find(x => x.registro_id === r.id), v = vts.find(x => x.vigente_desde <= fecha);
      const hab = v ? Number([0, 6].includes(new Date(fecha + 'T12:00:00').getDay()) ? v.valor_finde : v.valor_normal) : null;
      const i = h('input', { type: 'number', inputmode: 'numeric', min: 0, step: 1, value: m ? m.monto : '', placeholder: hab == null ? 'Sin valor habitual' : 'Habitual ' + clp(hab), 'aria-label': 'Monto del turno de ' + t.nombre });
      const guardar = () => {
        const n = Number(i.value);
        if (i.value === '' || !Number.isInteger(n) || n < 0) return aviso('Escribe el monto del turno: un número entero desde 0.', true);
        run(async () => { await ok(sb.from('montos_turno').upsert({ registro_id: r.id, monto: n }, { onConflict: 'registro_id' })); aviso(`Turno de ${t.nombre}: ${clp(n)}.`, false); await cargar(); });
      };
      return h('div', { class: 'sub turno-monto' }, h('div', { class: 'muted' }, m ? `Turno con monto propio: ${clp(m.monto)}` : hab == null ? 'Turno sin valor definido: escribe el monto' : `Turno al valor habitual: ${clp(hab)}`),
        h('div', { class: 'inline' }, i, h('button', { class: 'btn sm', onclick: guardar }, 'Guardar monto'),
          m && h('button', { class: 'btn sm sec', onclick: () => run(async () => { await ok(sb.from('montos_turno').delete().eq('registro_id', r.id).select()); aviso('Vuelve al valor habitual.', false); await cargar(); }) }, 'Usar habitual')));
    }
    function notaAtraso(t) {
      const tarde = esGer() ? regs.filter(r => r.trabajador_id === t.id && atrasado(r)).map(r => fechaCl(r.creado_en)).sort() : [];
      return tarde.length ? h('p', { class: 'muted anotado-tarde' }, 'Anotado atrasado el ' + dm(tarde[tarde.length - 1])) : null;
    }
    function pintar() {
      const marcados = trab.filter(t => EXCL.some(c => get(t.id, c))).length;
      fill(lista, avisosLicencia(lics, esGer()),
        h('p', { class: 'muted' }, trab.length ? `${marcados} de ${trab.length} con estado marcado` + (marcados < trab.length ? ` · faltan ${trab.length - marcados}` : ' · completo') : 'No hay personal cargado en esta empresa.'),
        trab.map(t => {
          const estado = EXCL.find(c => get(t.id, c));
          const he = get(t.id, 'hora_extra'), fe = get(t.id, 'feriado');
          const chip = (label, pressed, fn, cls) => h('button', { class: 'chip ' + (cls || ''), 'aria-pressed': pressed ? 'true' : 'false', onclick: fn }, label);
          // Licencia registrada (o marcada antes, para la encargada): nada que anotar
          const lic = get(t.id, 'licencia'), vig = lics.find(l => l.trabajador_id === t.id);
          if (lic && (lic.licencia_id || !esGer())) return h('div', { class: 'card con-licencia' },
            h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h3', {}, t.nombre), t.cargo && h('span', { class: 'muted' }, t.cargo)),
              h('span', { class: 'badge warn' }, 'Licencia' + (vig ? ' hasta el ' + dmy(vig.termino) : ''))),
            h('p', { class: 'muted' }, 'Con licencia registrada: no hay que marcar nada.'));
          return h('div', { class: 'card' },
            h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h3', {}, t.nombre), t.cargo && h('span', { class: 'muted' }, t.cargo)),
              he && h('span', { class: 'badge ' + (he.aprobado === true ? 'ok' : he.aprobado === false ? 'bad' : 'warn') }, 'extra ' + (he.aprobado === true ? 'aprobada' : he.aprobado === false ? 'rechazada' : 'pendiente'))),
            h('div', { class: 'chips' },
              chip('Asistió', estado === 'asistencia', () => marcar(t.id, 'asistencia', estado !== 'asistencia'), 's-asistencia'),
              chip('Ausente', estado === 'ausencia', () => marcar(t.id, 'ausencia', estado !== 'ausencia'), 's-ausencia'),
              chip('Libre', estado === 'libre', () => marcar(t.id, 'libre', estado !== 'libre'), 's-libre'),   // 020: día libre (no cambia ningún pago)
              // «Licencia» ya no se marca a mano (se registra en Novedades): solo queda para quitar una marca antigua
              estado === 'licencia' && chip('Licencia', true, () => marcar(t.id, 'licencia', false), 's-licencia'),
              chip('Turno extra', !!get(t.id, 'turno_extra'), () => marcar(t.id, 'turno_extra', !get(t.id, 'turno_extra'))),
              chip('Hora extra' + (he ? ' · ' + fmtMin(he.minutos) : ''), !!he, () => { edit = edit && edit.tid === t.id && edit.c === 'hora_extra' ? null : { tid: t.id, c: 'hora_extra' }; pintar(); }),
              chip('Feriado' + (fe ? ' · ' + fmtMin(fe.minutos) : ''), !!fe, () => { edit = edit && edit.tid === t.id && edit.c === 'feriado' ? null : { tid: t.id, c: 'feriado' }; pintar(); })),
            edit && edit.tid === t.id && editor(t, edit.c), montoTurno(t), notaAtraso(t));
        }));
    }
    await run(cargar);
  }

  // Encabezados fijos también cuando baja la PÁGINA (el sticky de CSS solo cubre el desplazamiento dentro de la caja):
  // si la caja se esconde bajo la barra superior, la fila de títulos baja lo mismo, sin pasarse de la última fila.
  function fijarTitulos() {
    const barra = document.querySelector('.top'); const tope = barra ? barra.getBoundingClientRect().bottom : 0;
    document.querySelectorAll('.scroll thead').forEach(th => {
      const caja = th.closest('.scroll').getBoundingClientRect();
      const d = Math.max(0, Math.min(tope - caja.top, caja.height - th.offsetHeight * 2));
      th.querySelectorAll('th').forEach(c => { c.style.transform = d ? `translateY(${d}px)` : ''; });
    });
  }
  addEventListener('scroll', fijarTitulos, { passive: true }); addEventListener('resize', fijarTitulos);

  // ---------- CONSUMOS ----------
  // 009: se anota el precio de carta; cada consumo trae su % de descuento. Se redondea una vez sobre la suma, como la base.
  const conDcto = rs => Math.round(rs.reduce((a, r) => a + r.monto * (100 - Number(r.descuento_pct || 0)), 0) / 100);
  const txtDcto = rs => rs.some(r => Number(r.descuento_pct) > 0) ? ` · con descuento: ${clp(conDcto(rs))}` : '';
  async function vistaConsumos(box) {
    const ger = esGer(); let desde = hoy(), hasta = hoy(), minimo = null;
    if (!ger) { try { minimo = await desdeCajera(); } catch (e) { minimo = hoy(); } }
    let dia = hoy();
    if (ger) {
      try { const per = await periodoDe(mesPago(await parEmpresa())); desde = per.desde; hasta = per.hasta; } catch (e) { return aviso(msgErr(e), true); }
    }
    let trab = [], sinDesc = [];
    const lista = h('div'); const form = h('div');
    const titulo = h('h2', { id: 'titulo-consumos' }, ger ? `Consumos del periodo ${dm(desde)} al ${dm(hasta)}` : 'Consumos de hoy');
    add(box, h('h2', {}, 'Consumo del personal'), h('p', { class: 'muted' }, 'Crédito de la empresa (aparte de la colación). Anota el precio de carta: el descuento se aplica solo.'), form,
      titulo, lista);
    async function cargar() {
      trab = await ok(sb.from('trabajadores').select('*').eq('empresa_id', S.empresa.id).eq('activo', true).order('nombre'));
      const sel = h('select', { id: 'ct', required: true }, h('option', { value: '' }, 'Elegir persona…'), trab.map(t => h('option', { value: t.id }, t.nombre)));
      const monto = h('input', { id: 'cm', type: 'number', inputmode: 'numeric', min: 1, max: 500000, step: 1, placeholder: 'Precio de carta, sin descuento', required: true });
      const desc = h('input', { id: 'cd', type: 'text', maxlength: 120, placeholder: 'Qué consumió (opcional)' });
      const btn = h('button', { class: 'btn', type: 'submit' }, 'Anotar consumo');
      const atr = h('p', { class: 'msg err', id: 'aviso-atrasado', hidden: true });
      const fec = h('input', { id: 'cf', type: 'date', value: dia, min: minimo, max: hoy(), onchange: () => {
        const v = fec.value;
        if (v && (v > hoy() || (minimo && v < minimo))) aviso(`La fecha debe estar entre el ${minimo ? dmy(minimo) : 'inicio'} y hoy.`, true);
        dia = v && v <= hoy() && (!minimo || v >= minimo) ? v : hoy(); fec.value = dia;
        atr.hidden = dia === hoy(); atr.textContent = `Ojo: el consumo quedará con fecha ${fechaLarga(dia)}, no hoy.`;
        if (!ger) { titulo.textContent = dia === hoy() ? 'Consumos de hoy' : `Consumos del ${dm(dia)}`; run(lista_); }
      } });
      fill(form, h('form', { class: 'card', onsubmit: ev => {
        ev.preventDefault(); const m = Number(monto.value);
        if (!sel.value) return aviso('Elige a la persona.', true);
        if (!Number.isInteger(m) || m < 1 || m > 500000) return aviso('Monto inválido: entero entre 1 y 500.000.', true);
        btn.disabled = true;
        const nuevo = { trabajador_id: sel.value, monto: m, descripcion: desc.value.trim() || null };
        if (dia !== hoy()) nuevo.fecha = dia;     // hoy: la fecha la pone la base
        run(async () => { const [n] = await ok(sb.from('consumos').insert(nuevo).select()); monto.value = ''; desc.value = ''; aviso('Consumo anotado' + (dia !== hoy() ? ` (${dm(dia)})` : '') + ': ' + clp(m) + txtDcto([n]), false); await lista_(); }).finally(() => { btn.disabled = false; });
      } },
        (ger || minimo < hoy()) && h('div', { class: 'field' }, h('label', { for: 'cf' }, 'Fecha del consumo'), fec), atr,
        h('div', { class: 'field' }, h('label', { for: 'ct' }, 'Persona'), sel),
        h('div', { class: 'field' }, h('label', { for: 'cm' }, 'Precio'), monto),
        h('div', { class: 'field' }, h('label', { for: 'cd' }, 'Detalle'), desc), btn));
      await lista_();
    }
    async function lista_() {
      const rows = await ok(sb.from('consumos').select('*').eq('empresa_id', S.empresa.id).gte('fecha', ger ? desde : dia).lte('fecha', ger ? hasta : dia).order('creado_en', { ascending: false }));
      if (ger) sinDesc = (await ok(sb.from('consumo_sin_descuento').select('*'))).map(x => x.trabajador_id);
      const nom = id => (trab.find(t => t.id === id) || {}).nombre || '—';
      const vivos = rows.filter(r => !r.anulado); const total = vivos.reduce((a, r) => a + r.monto, 0);
      const porPersona = {}; vivos.forEach(r => { (porPersona[r.trabajador_id] = porPersona[r.trabajador_id] || []).push(r); });
      const suma = rs => rs.reduce((a, r) => a + r.monto, 0);
      fill(lista, 
        h('p', {}, h('strong', {}, 'Total: ' + clp(total)), h('span', { class: 'muted' }, ` a precio de carta (${vivos.length} consumos)`)),
        ger && vivos.some(r => sinDesc.includes(r.trabajador_id)) && h('p', { class: 'muted', id: 'sin-descuento' }, `De ese total, no se descuentan: ${clp(vivos.filter(r => sinDesc.includes(r.trabajador_id)).reduce((a, r) => a + r.monto, 0))}.`),
        ger && Object.keys(porPersona).length > 0 && h('div', { class: 'card' }, h('h3', {}, 'Por persona'),
          Object.entries(porPersona).sort((a, b) => suma(b[1]) - suma(a[1])).map(([id, rs]) => h('div', { class: 'row', 'data-total': nom(id) }, h('span', { class: 'grow' }, nom(id), sinDesc.includes(id) && h('span', { class: 'badge warn' }, 'no se descuenta'),
            h('div', { class: 'muted' }, 'carta ' + clp(suma(rs)) + (sinDesc.includes(id) ? '' : txtDcto(rs)))), h('strong', {}, clp(sinDesc.includes(id) ? 0 : conDcto(rs)))))),
        rows.length === 0 && h('p', { class: 'muted' }, 'Sin consumos.'),
        rows.map(r => h('div', { class: 'card' }, h('div', { class: 'row' },
          h('div', { class: 'grow', style: r.anulado ? 'text-decoration:line-through;opacity:.6' : '' }, h('strong', {}, nom(r.trabajador_id)), h('div', { class: 'muted' }, (ger ? r.fecha + ' · ' : '') + (r.descripcion || 'sin detalle') + txtDcto([r]) + (ger && atrasado(r) ? ` · anotado atrasado el ${dm(fechaCl(r.creado_en))}` : ''))),
          h('strong', {}, clp(r.monto)),
          !r.anulado && (ger || !r.creado_en || fechaCl(r.creado_en) === hoy()) && h('button', { class: 'btn sm sec', onclick: () => run(async () => { const d = await ok(sb.from('consumos').update({ anulado: true }).eq('id', r.id).select()); if (!d || !d.length) throw new Error('No se pudo anular (solo se puede el mismo día en que se anotó)'); await lista_(); }) }, 'Anular')))));
    }
    await run(cargar);
  }

  // ---------- EQUIPO (solo gerencia) ----------
  // Toda persona nueva entra con su contrato: sueldo y jornada obligatorios. La jornada es
  // full time (calcula SIEMPRE con la jornada legal, diga lo que diga el papel), part time (sus horas) o art. 22.
  const txtJornada = (c, jl) => c.sin_jornada ? 'art. 22 (sin jornada)'
    : c.tipo_jornada === 'part_time' ? `part time ${Number(c.horas_semanales)} h`
    : c.tipo_jornada === 'full_time' ? `full time ${jl ?? '?'} h` + (c.horas_papel ? ` (papel ${Number(c.horas_papel)} h)` : '')
    : 'jornada sin definir';
  async function vistaEquipo(box) {
    const lista = h('div'); const form = h('div');
    add(box, h('h2', {}, 'Equipo'), form, lista);
    const [par, jls] = await Promise.all([
      ok(sb.from('parametros').select('*').eq('empresa_id', S.empresa.id).maybeSingle()).catch(() => null),
      ok(sb.from('jornada_legal').select('*')).catch(() => [])]);
    const JL = jornadaEn(jls || [], hoy());
    const campo = (id, label, attrs) => { const i = h('input', Object.assign({ id }, attrs || {})); return [h('div', { class: 'field' }, h('label', { for: id }, label), i), i]; };
    const [fNom, iNom] = campo('en', 'Nombre completo *', { required: true });
    const [fCar, iCar] = campo('ec', 'Cargo');
    const [fRut, iRut] = campo('er', 'RUT (o documento)');
    const [fCon, iCon] = campo('et', 'Contacto');
    const [fIng, iIng] = campo('ei', 'Fecha de ingreso', { type: 'date' });
    const tipo = h('select', { id: 'tp' }, h('option', { value: 'liquidacion' }, 'Con liquidación'), h('option', { value: 'boleta' }, 'Boleta de honorarios'));
    const sug = par && par.sueldo_base_sugerido ? String(par.sueldo_base_sugerido) : '';
    const [fSue, iSue] = campo('es', 'Sueldo base mensual *', { type: 'number', inputmode: 'numeric', min: 1, required: true, value: sug });
    const jor = h('select', { id: 'ej', required: true }, h('option', { value: '' }, 'Elegir jornada…'),
      h('option', { value: 'full_time' }, `Full time (${JL ?? '?'} h legales)`), h('option', { value: 'part_time' }, 'Part time (horas propias)'), h('option', { value: 'art22' }, 'Art. 22 (sin jornada)'));
    const [fHor, iHor] = campo('eh', `Horas semanales del part time * (menos de ${JL ?? '?'})`, { type: 'number', step: '0.5', min: 1, max: 44 });
    fHor.hidden = true; jor.addEventListener('change', () => { fHor.hidden = jor.value !== 'part_time'; });
    const [fPap, iPap] = campo('ep', 'Horas que dice el papel (opcional, solo referencia)', { type: 'number', step: '0.5', min: 1, max: 45 });
    const [fCol, iCol] = campo('eco', 'Colación mensual (opcional)', { type: 'number', inputmode: 'numeric', min: 0 });
    const [fMov, iMov] = campo('emo', 'Movilización mensual (opcional)', { type: 'number', inputmode: 'numeric', min: 0 });
    const [fVig, iVig] = campo('ev', 'Contrato vigente desde *', { type: 'date', required: true, value: hoy() });
    // modalidad y término del plazo (005): alimentan los avisos de plazo fijo del panel
    const mod = h('select', { id: 'emod' }, h('option', { value: '' }, 'Sin dato'), h('option', { value: 'indefinido' }, 'Indefinido'),
      h('option', { value: 'plazo_fijo' }, 'Plazo fijo'), h('option', { value: 'sin_contrato' }, 'Sin contrato escrito'));
    const [fPlz, iPlz] = campo('eplz', 'Plazo fijo hasta *', { type: 'date' });
    fPlz.hidden = true; mod.addEventListener('change', () => { fPlz.hidden = mod.value !== 'plazo_fijo'; });
    const btn = h('button', { class: 'btn', type: 'submit' }, 'Agregar persona');
    const det = h('details', { class: 'card' }, h('summary', { style: 'font-weight:600;min-height:44px;cursor:pointer' }, 'Agregar persona'),
      h('form', { novalidate: true, onsubmit: ev => {
        ev.preventDefault();
        const nombre = iNom.value.trim(); if (!nombre) return aviso('Falta el nombre.', true);
        const r = rutOk(iRut.value); if (iRut.value.trim() && r === false) return aviso('El dígito verificador del RUT no calza. Revísalo.', true);
        const sueldo = Number(iSue.value);
        if (iSue.value === '' || !Number.isInteger(sueldo) || sueldo <= 0) return aviso('Falta el sueldo base: toda persona nueva entra con su sueldo.', true);
        if (!jor.value) return aviso('Elige la jornada: full time, part time o art. 22.', true);
        const hpt = Number(iHor.value);
        if (jor.value === 'part_time' && !(hpt > 0 && (JL == null || hpt < JL))) return aviso(`Part time: anota sus horas semanales (más de 0 y menos de ${JL ?? 'la jornada legal'}).`, true);
        if (!iVig.value) return aviso('Falta la fecha de inicio del contrato.', true);
        if (mod.value === 'plazo_fijo' && !iPlz.value) return aviso('Plazo fijo: falta la fecha de término.', true);
        if (mod.value === 'plazo_fijo' && iPlz.value < iVig.value) return aviso('El plazo no puede terminar antes de que empiece el contrato.', true);
        const num = i => (i.value === '' ? null : Number(i.value));
        btn.disabled = true;
        run(async () => {
          await ok(sb.rpc('agregar_persona', { p_empresa: S.empresa.id, p_nombre: nombre, p_tipo: tipo.value, p_sueldo_base: sueldo, p_jornada: jor.value,
            p_horas: jor.value === 'part_time' ? hpt : null, p_vigente_desde: iVig.value, p_cargo: iCar.value.trim() || null, p_rut: iRut.value.trim() || null,
            p_contacto: iCon.value.trim() || null, p_fecha_ingreso: iIng.value || null, p_horas_papel: num(iPap), p_colacion: num(iCol) ?? 0, p_movilizacion: num(iMov) ?? 0,
            p_modalidad: mod.value || null, p_plazo_hasta: mod.value === 'plazo_fijo' ? iPlz.value : null }));
          [iNom, iCar, iRut, iCon, iIng, iHor, iPap, iCol, iMov, iPlz].forEach(i => { i.value = ''; });
          iSue.value = sug; jor.value = ''; fHor.hidden = true; iVig.value = hoy(); mod.value = ''; fPlz.hidden = true;
          aviso('Agregado: ' + nombre, false); await cargar();
        }).finally(() => { btn.disabled = false; });
      } }, fNom, fCar, fRut, fCon, fIng, h('div', { class: 'field' }, h('label', { for: 'tp' }, 'Tipo de pago'), tipo), fSue,
      h('div', { class: 'field' }, h('label', { for: 'ej' }, 'Jornada *'), jor), fHor, fPap, fCol, fMov, fVig,
      h('div', { class: 'field' }, h('label', { for: 'emod' }, 'Modalidad del contrato'), mod), fPlz,
      h('p', { class: 'muted' }, `Sueldo sugerido: el de parámetros de la empresa (cámbialo si corresponde). Full time calcula siempre con la jornada legal (${JL ?? '?'} h), aunque el papel diga otra cosa. Part time solo si está pactado.`), btn));
    add(form, det);
    async function cargar() {
      const [trab, priv, con, rens, sinD] = await Promise.all([
        ok(sb.from('trabajadores').select('*').eq('empresa_id', S.empresa.id).order('nombre')),
        ok(sb.from('trabajadores_privado').select('*')), ok(sb.from('contratos').select('*').order('vigente_desde', { ascending: false })),
        ok(sb.from('renovaciones_plazo').select('*').order('hasta')).catch(() => []),
        ok(sb.from('consumo_sin_descuento').select('*'))]);
      fill(lista, h('p', { class: 'muted' }, `${trab.filter(t => t.activo).length} activos de ${trab.length}`),
        trab.map(t => {
          const p = priv.find(x => x.trabajador_id === t.id) || {};
          const vers = con.filter(x => x.trabajador_id === t.id); const c = vers[0];   // versiones, la más reciente primero
          const ren = rens.filter(r => r.trabajador_id === t.id);
          const vence = c && c.modalidad === 'plazo_fijo' ? [c.plazo_hasta, ...ren.map(r => r.hasta)].filter(Boolean).sort().pop() || null : null;
          const acc = h('div', { class: 'acc' });
          const sinDesc = sinD.some(x => x.trabajador_id === t.id);
          return h('div', { class: 'card', style: t.activo ? '' : 'opacity:.6', 'data-persona': t.nombre }, h('div', { class: 'row' },
            h('div', { class: 'grow' }, h('h3', {}, t.nombre), h('div', { class: 'muted' }, [t.cargo, p.rut].filter(Boolean).join(' · ') || 'sin datos'),
              c ? h('div', { class: 'muted' }, `${c.tipo === 'boleta' ? 'Boleta' : 'Liquidación'} · ${clp(c.sueldo_base)} · ${txtJornada(c, JL)} desde ${c.vigente_desde}`) : h('span', { class: 'badge warn' }, 'sin contrato cargado'),
              c && h('div', { class: 'muted' }, txtModalidad(c, vence, ren.length)),
              sinDesc && h('span', { class: 'badge warn' }, 'consumos sin descuento')),
            h('button', { class: 'btn sm sec', onclick: () => run(async () => { await ok(sb.from('trabajadores').update({ activo: !t.activo }).eq('id', t.id)); await cargar(); }) }, t.activo ? 'Desactivar' : 'Activar')),
            c && h('div', { class: 'row', style: 'margin-top:8px' },
              h('button', { class: 'btn sm sec', onclick: () => fill(acc, formCambio(t, c)) }, 'Cambiar contrato'),
              c.modalidad === 'plazo_fijo' && h('button', { class: 'btn sm sec', onclick: () => fill(acc, formRenovar(t, c, vence, ren)) }, c.plazo_hasta ? 'Renovar plazo' : 'Anotar término'),
              h('button', { class: 'btn sm sec', onclick: () => fill(acc, listaVersiones(vers)) }, `Versiones (${vers.length})`)),
            acc);
        }));
    }
    const txtModalidad = (c, vence, nren) => c.modalidad === 'plazo_fijo'
      ? (c.plazo_hasta ? `Plazo fijo hasta ${dmy(vence)}` + (nren ? ` (renovado ${nren} ${nren === 1 ? 'vez' : 'veces'})` : '') : 'Plazo fijo SIN fecha de término')
      : c.modalidad === 'indefinido' ? 'Indefinido' : c.modalidad === 'sin_contrato' ? 'Sin contrato escrito' : 'Modalidad sin dato';
    const listaVersiones = vers => h('div', { class: 'sub' }, h('h4', {}, 'Versiones del contrato (no se borran)'),
      vers.map(v => h('div', { class: 'muted', style: 'margin:4px 0' }, `${dmy(v.vigente_desde)} → ${v.vigente_hasta ? dmy(v.vigente_hasta) : 'vigente'} · ${clp(v.sueldo_base)} · ${txtJornada(v, JL)}` + (v.fuente ? ` · ${v.fuente}` : ''))));
    // Cambio de contrato = VERSIÓN NUEVA con fecha de inicio: la anterior se cierra el día antes; nunca se sobrescribe.
    function formCambio(t, c) {
      const id = s => 'cc-' + s;
      const inp = (k, label, attrs) => { const i = h('input', Object.assign({ id: id(k) }, attrs)); return [h('div', { class: 'field' }, h('label', { for: id(k) }, label), i), i]; };
      const [fDes, iDes] = inp('desde', 'Rige desde *', { type: 'date', value: primeroMesSig(hoy()) });
      const tp = h('select', { id: id('tipo') }, h('option', { value: 'liquidacion' }, 'Con liquidación'), h('option', { value: 'boleta' }, 'Boleta de honorarios')); tp.value = c.tipo;
      const [fSue, iSue] = inp('sueldo', 'Sueldo base mensual *', { type: 'number', inputmode: 'numeric', min: 1, value: c.sueldo_base });
      const [fPapB, iPapB] = inp('papel', 'Base que dice el papel (opcional)', { type: 'number', inputmode: 'numeric', min: 1, value: c.sueldo_base_papel ?? '' });
      const jo = h('select', { id: id('jornada') }, h('option', { value: 'full_time' }, `Full time (${JL ?? '?'} h legales)`), h('option', { value: 'part_time' }, 'Part time (horas propias)'), h('option', { value: 'art22' }, 'Art. 22 (sin jornada)'));
      jo.value = c.sin_jornada ? 'art22' : (c.tipo_jornada || 'full_time');
      const [fHpt, iHpt] = inp('horas', `Horas semanales del part time * (menos de ${JL ?? '?'})`, { type: 'number', step: '0.5', min: 1, max: 44, value: c.horas_semanales ?? '' });
      fHpt.hidden = jo.value !== 'part_time'; jo.addEventListener('change', () => { fHpt.hidden = jo.value !== 'part_time'; });
      const [fHp, iHp] = inp('hpapel', 'Horas que dice el papel (opcional)', { type: 'number', step: '0.5', min: 1, max: 45, value: c.horas_papel ?? '' });
      const [fCol, iCol] = inp('col', 'Colación mensual', { type: 'number', inputmode: 'numeric', min: 0, value: c.colacion ?? 0 });
      const [fMov, iMov] = inp('mov', 'Movilización mensual', { type: 'number', inputmode: 'numeric', min: 0, value: c.movilizacion ?? 0 });
      const md = h('select', { id: id('mod') }, h('option', { value: '' }, 'Sin dato'), h('option', { value: 'indefinido' }, 'Indefinido'), h('option', { value: 'plazo_fijo' }, 'Plazo fijo'), h('option', { value: 'sin_contrato' }, 'Sin contrato escrito'));
      md.value = c.modalidad || '';
      const [fPl, iPl] = inp('plazo', 'Plazo fijo hasta *', { type: 'date', value: c.plazo_hasta || '' });
      fPl.hidden = md.value !== 'plazo_fijo'; md.addEventListener('change', () => { fPl.hidden = md.value !== 'plazo_fijo'; });
      const [fNota, iNota] = inp('nota', 'Motivo (opcional, ej. anexo del 20-11)', { type: 'text', maxlength: 120 });
      const ojo = h('p', { class: 'msg', id: 'cc-aviso' });
      const revisar = () => {
        const d = iDes.value; const ms = [];
        if (d) ms.push(`Se guarda como versión nueva desde el ${dmy(d)}; la actual queda hasta el ${dmy(masDias(d, -1))}. Los meses anteriores no cambian.`);
        if (d && d.slice(8) !== '01') ms.push('Empieza a mitad de mes: hoy la app calcula ese mes completo con la versión nueva (regla por confirmar, ver revisión).');
        if (d && d < mesIni(mesActual())) ms.push('Rige desde un mes pasado: cambia el cálculo de ese mes.');
        ojo.textContent = ms.join(' ');
      };
      iDes.addEventListener('input', revisar); revisar();
      const btnG = h('button', { class: 'btn', type: 'submit' }, 'Guardar versión nueva');
      return h('form', { class: 'sub', id: 'form-cambio', novalidate: true, onsubmit: ev => {
        ev.preventDefault();
        const s = Number(iSue.value), hpt = Number(iHpt.value), num = i => (i.value === '' ? null : Number(i.value));
        if (!iDes.value) return aviso('Falta la fecha desde la que rige el cambio.', true);
        if (iDes.value <= c.vigente_desde) return aviso(`El cambio debe regir después del ${dmy(c.vigente_desde)} (inicio de la versión actual).`, true);
        if (!Number.isInteger(s) || s <= 0) return aviso('Falta el sueldo base.', true);
        if (jo.value === 'part_time' && !(hpt > 0 && (JL == null || hpt < JL))) return aviso(`Part time: anota sus horas semanales (más de 0 y menos de ${JL ?? 'la jornada legal'}).`, true);
        if (md.value === 'plazo_fijo' && !iPl.value) return aviso('Plazo fijo: falta la fecha de término.', true);
        btnG.disabled = true;
        run(async () => {
          await ok(sb.rpc('cambiar_contrato', { p_contrato: c.id, p_desde: iDes.value, p_tipo: tp.value, p_sueldo_base: s, p_jornada: jo.value,
            p_horas: jo.value === 'part_time' ? hpt : null, p_sueldo_base_papel: num(iPapB), p_horas_papel: num(iHp), p_colacion: num(iCol) ?? 0,
            p_movilizacion: num(iMov) ?? 0, p_modalidad: md.value || null, p_plazo_hasta: md.value === 'plazo_fijo' ? iPl.value : null, p_nota: iNota.value.trim() || null }));
          aviso(`${t.nombre}: versión nueva desde el ${dmy(iDes.value)} (${clp(s)}). La anterior queda hasta el ${dmy(masDias(iDes.value, -1))}; los meses anteriores no cambian.`, false);
          await cargar();
        }).finally(() => { btnG.disabled = false; });
      } }, h('h4', {}, 'Cambiar contrato de ' + t.nombre), fDes, ojo,
        h('div', { class: 'field' }, h('label', { for: id('tipo') }, 'Tipo de pago'), tp), fSue, fPapB,
        h('div', { class: 'field' }, h('label', { for: id('jornada') }, 'Jornada *'), jo), fHpt, fHp, fCol, fMov,
        h('div', { class: 'field' }, h('label', { for: id('mod') }, 'Modalidad'), md), fPl, fNota, btnG);
    }
    // Plazo fijo: cada renovación queda en el historial (004). Si falta el término del plazo, se anota (dato faltante, no es un cambio de sueldo).
    function formRenovar(t, c, vence, ren) {
      if (!c.plazo_hasta) {
        const f = h('input', { id: 'rn-plazo', type: 'date' });
        return h('div', { class: 'sub' }, h('h4', {}, 'Anotar término del plazo fijo'), h('div', { class: 'field' }, h('label', { for: 'rn-plazo' }, 'Plazo hasta *'), f),
          h('button', { class: 'btn', onclick: () => { if (!f.value) return aviso('Falta la fecha.', true);
            run(async () => { await ok(sb.from('contratos').update({ plazo_hasta: f.value }).eq('id', c.id)); aviso('Término del plazo anotado: ' + dmy(f.value), false); await cargar(); }); } }, 'Guardar término'));
      }
      const nh = h('input', { id: 'rn-hasta', type: 'date', min: masDias(vence, 1) }); const fe = h('input', { id: 'rn-firma', type: 'date' });
      const nt = h('input', { id: 'rn-nota', type: 'text', maxlength: 120, placeholder: 'Nota (opcional)' });
      return h('div', { class: 'sub', id: 'form-renovar' }, h('h4', {}, 'Renovar plazo fijo de ' + t.nombre),
        h('p', { class: 'muted' }, `Plazo actual hasta el ${dmy(vence)}.` + (ren.length ? ` Renovaciones registradas: ${ren.map(r => 'hasta ' + dmy(r.hasta)).join(', ')}.` : ' Sin renovaciones registradas.')),
        h('div', { class: 'field' }, h('label', { for: 'rn-hasta' }, 'Nuevo término *'), nh), h('div', { class: 'field' }, h('label', { for: 'rn-firma' }, 'Anexo firmado el'), fe),
        h('div', { class: 'field' }, nt),
        h('button', { class: 'btn', onclick: () => {
          if (!nh.value || nh.value <= vence) return aviso(`El nuevo término debe ser después del ${dmy(vence)}.`, true);
          run(async () => { await ok(sb.from('renovaciones_plazo').insert({ trabajador_id: t.id, hasta: nh.value, firmada_el: fe.value || null, nota: nt.value.trim() || null }));
            aviso(`${t.nombre}: plazo renovado hasta el ${dmy(nh.value)} (queda en el historial).`, false); await cargar(); });
        } }, 'Guardar renovación'));
    }
    await run(cargar);
  }

  // ---------- CIERRE (solo gerencia): vive en cierre.js ----------
  const vistaCierre = box => run(() => window.VistaCierre({ h, fill, add, sb, ok, run, aviso, S, clp, dmy, mesPago, parEmpresa }, box));

  // ---------- RESUMEN (solo gerencia) ----------
  async function vistaResumen(box) {
    let ym; try { ym = mesPago(await parEmpresa()); } catch (e) { return aviso(msgErr(e), true); }
    const ultimo = ym;
    const cuerpo = h('div');
    add(box, h('div', { class: 'field' }, h('label', { for: 'ym' }, 'Mes que se paga'), h('input', { id: 'ym', type: 'month', value: ym, max: ultimo, onchange: e => { ym = e.target.value || ultimo; run(cargar); } })), cuerpo);
    async function cargar() {
      const ini = mesIni(ym), fin = mesFin(ym), per = await periodoDe(ym);
      const [res, trab, pend, par, vt, bfs, bvs, hant, agu, pres, libs] = await Promise.all([
        ok(sb.rpc('resumen_mensual', { p_empresa: S.empresa.id, p_mes: ini })),
        ok(sb.from('trabajadores').select('id,nombre').eq('empresa_id', S.empresa.id).eq('activo', true).order('nombre')),
        ok(sb.from('registros').select('*').eq('empresa_id', S.empresa.id).eq('criterio', 'hora_extra').is('aprobado', null).gte('fecha', per.desde).lte('fecha', per.hasta).order('fecha'))
          .then(l => l.filter(r => r.pagado_fuera !== true)),   // 016: lo ya pagado fuera no se aprueba aquí (sin la columna, no filtra nada)
        ok(sb.from('parametros').select('*').eq('empresa_id', S.empresa.id).maybeSingle()),
        ok(sb.from('valores_turno').select('*').eq('empresa_id', S.empresa.id).order('vigente_desde', { ascending: false })),
        ok(sb.from('bonos_fijos').select('*').lte('vigente_desde', fin).order('vigente_desde')),
        ok(sb.from('movimientos').select('*').eq('mes', ini).eq('tipo', 'bono')),
        ok(sb.from('horas_mes_anterior').select('*').eq('mes', ini)),
        // 015: aguinaldo pagado (SOLO informativo: no se suma a ninguna columna) y préstamos con N.º de cuota y saldo
        ok(sb.from('movimientos').select('trabajador_id,monto').eq('mes', ini).eq('tipo', 'aguinaldo_pagado')).catch(() => []),
        ok(sb.rpc('prestamos_estado', { p_empresa: S.empresa.id, p_mes: ini })).catch(() => null),
        // 020: días libres del periodo (solo se muestran dentro de «Asist.»; no cambian ningún pago). Sin la 020 = 0.
        ok(sb.rpc('dias_libres', { p_empresa: S.empresa.id, p_mes: ini })).catch(() => [])]);
      res.forEach(r => { const l = (libs || []).find(x => x.trabajador_id === r.trabajador_id); r.dias_libres = l ? Number(l.libres) || 0 : 0; });
      const aguinaldo = id => agu.filter(a => a.trabajador_id === id).reduce((s, a) => s + Number(a.monto), 0);
      const hayAguinaldo = res.some(r => aguinaldo(r.trabajador_id) > 0);
      const tope = par ? Number(par.tope_descuento_pct) : 15;
      const nom = id => (trab.find(t => t.id === id) || {}).nombre || '—';
      // Estado de la persona (resumen v2, migración 003): completo, art22 o pendiente (sin contrato)
      const est = r => r.estado || (r.sueldo_base == null ? 'pendiente' : 'completo');
      // Un monto en null NUNCA se muestra como $0: sin contrato = «pendiente»; art. 22 = «no aplica»
      const plata = (r, k, f = clp) => r[k] != null ? f(r[k]) : est(r) === 'pendiente' ? h('span', { class: 'badge warn' }, 'pendiente') : est(r) === 'art22' ? h('span', { class: 'muted' }, 'no aplica') : '—';
      const estado = r => est(r) === 'pendiente' ? h('span', { class: 'badge warn' }, 'pendiente') : est(r) === 'art22' ? 'art. 22' : 'completo';
      const jornada = r => r.horas_semanales == null ? '—' : (r.tipo_jornada === 'part_time' ? 'PT ' : '') + Number(r.horas_semanales) + ' h';
      const sinContrato = res.filter(r => est(r) === 'pendiente').length;
      const sinValor = res.reduce((a, r) => a + Number(r.turnos_sin_valor || 0), 0);
      const repetidos = bonosRepetidos(bfs, id => (trab.find(t => t.id === id) || {}).nombre, ini, fin);   // 27-dic: bono fijo repetido (solo aviso)
      fill(cuerpo,
        pend.length > 0 && h('div', { class: 'card' }, h('h3', {}, `Horas extra por aprobar (${pend.length})`),
          pend.map(r => h('div', { class: 'row', style: 'margin-top:8px' }, h('span', { class: 'grow' }, `${nom(r.trabajador_id)} · ${r.fecha} · ${fmtMin(r.minutos)}`),
            h('button', { class: 'btn sm', onclick: () => run(async () => { await ok(sb.from('registros').update({ aprobado: true }).eq('id', r.id)); await cargar(); }) }, 'Aprobar'),
            h('button', { class: 'btn sm sec', onclick: () => run(async () => { await ok(sb.from('registros').update({ aprobado: false }).eq('id', r.id)); await cargar(); }) }, 'Rechazar')))),
        sinContrato > 0 && h('div', { class: 'msg err' }, `${sinContrato} persona(s) sin contrato cargado: sus montos salen como «pendiente» (no $0) hasta cargar sueldo y jornada.`),
        sinValor > 0 && h('div', { class: 'msg err' }, `${sinValor} turno(s) extra sin valor definido: define el valor del turno más abajo.`),
        h('h2', {}, 'Resumen del mes'),
        h('p', { id: 'periodo' }, h('strong', {}, `Periodo: ${dmy(per.desde)} al ${dmy(per.hasta)}`), h('span', { class: 'muted' }, ' · lo posterior entra en el mes siguiente')),
        repetidos.length > 0 && h('div', { class: 'msg aviso', id: 'aviso-bonos-repetidos', role: 'alert' },
          repetidos.map(c => h('div', { class: 'bono-repetido', 'data-persona': c.persona, style: 'margin:6px 0' }, h('strong', {}, 'Ojo:'), textoRepetido(c).slice(4)))),
        h('div', { class: 'scroll' }, h('table', {},
          h('thead', {}, h('tr', {}, ['Persona', 'Estado', 'Jornada', 'Días pag.', 'Asist.', 'Aus.', 'Lic.', 'Base mes', 'Valor hora', 'Extra aprob.', 'Extra mes ant.', 'Extra pend.', 'Pago extra', 'Horas feriado', 'Domingos', 'Pago dom.',
            'Colación', 'Movil.', 'Bonos fijos', 'Bonos var.', 'Turnos', 'Pago turnos', 'Consumo', 'Consumo sin desc.', '% sueldo', 'Anticipos', 'Cuotas prést.', 'Otros desc.',
            ...(hayAguinaldo ? ['Aguinaldo pagado'] : [])].map(x => h('th', x === 'Asist.' ? { title: 'Días trabajados: asistencia + días libres' } : {}, x)))),
          h('tbody', {}, res.map(r => h('tr', {}, h('td', {}, r.nombre), h('td', {}, estado(r)), h('td', {}, jornada(r)), h('td', {}, r.dias_pagados ?? '—'),
            h('td', {}, Number(r.dias_asistencia) + r.dias_libres), h('td', {}, r.ausencias), h('td', {}, r.licencias),   // 020: «Asist.» = asistencia + libres
            h('td', {}, plata(r, 'base_mes')), h('td', {}, plata(r, 'valor_hora', clp2)),
            h('td', {}, fmtMin(r.min_extra_aprobados)), h('td', {}, fmtMin(r.min_mes_anterior)), h('td', {}, fmtMin(r.min_extra_pendientes)), h('td', {}, plata(r, 'pago_horas_extra')), h('td', {}, fmtMin(r.min_feriado)),
            h('td', {}, String(r.n_domingos ?? 0)), h('td', {}, r.tipo_jornada === 'part_time' && Number(r.pago_domingos) === 0 ? h('span', { class: 'muted' }, 'no aplica') : plata(r, 'pago_domingos')),
            h('td', {}, plata(r, 'colacion_mes')), h('td', {}, plata(r, 'movilizacion_mes')), h('td', {}, clp(r.bonos_fijos_mes)), h('td', {}, clp(r.bonos_variables)),
            h('td', {}, Number(r.turnos_extra) + Number(r.turnos_finde)), h('td', {}, clp(r.pago_turnos)), h('td', {}, clp(r.consumo)), h('td', {}, clp(r.consumo_no_descontado)),
            h('td', { style: r.consumo_pct_sueldo > tope ? 'color:var(--bad);font-weight:700' : '' }, r.consumo_pct_sueldo == null ? '—' : r.consumo_pct_sueldo + '%'),
            h('td', {}, clp(r.anticipos)), h('td', {}, clp(r.cuotas_prestamo)), h('td', {}, clp(r.otros_descuentos)),
            hayAguinaldo && h('td', { class: 'info' }, aguinaldo(r.trabajador_id) > 0 ? clp(aguinaldo(r.trabajador_id)) : '—')))))),
        h('p', { class: 'muted' }, `Consumo sobre ${tope}% del sueldo se marca en rojo (tope por confirmar con el contador). Esto no es el sueldo líquido: no incluye AFP, salud, impuesto ni gratificación. Art. 22: sin valor hora, horas extra ni domingos. «Asist.» = días trabajados: asistencia + días libres (el libre no cambia ningún pago: ni días pagados, domingos, horas ni turnos). Domingos: cada día con asistencia en domingo se paga (por calendario, sin aprobación), salvo al part time. Pago extra incluye las horas del mes anterior. Horas feriado: las trabajadas en feriado; van al contador, la app no calcula su pago. Asistencia, horas, turnos y consumos se cuentan por el periodo de corte; bonos, anticipos y cuotas, por el mes. «Consumo» es lo que se descuenta; «sin desc.» se anota y no se descuenta. Bonos fijos y variables van en columnas separadas: no se suman entre sí.`),
        hayAguinaldo && h('p', { class: 'msg', id: 'nota-aguinaldo' }, `Aguinaldo pagado: ${res.filter(r => aguinaldo(r.trabajador_id) > 0).length} persona(s), ${clp(res.reduce((s, r) => s + aguinaldo(r.trabajador_id), 0))}. Es solo informativo (se pagó fuera de la plataforma): no se suma ni se resta en ninguna columna ni en el cierre.`),
        cardPrestamos(pres),
        formHorasAnt(trab, ini, hant), formBono(trab, ini, fin, bfs, bvs), formMov(trab, ini), cardMovimientos(trab, ini), formTurno(vt));
      // 26-dic: cada cifra del Resumen se toca para ver a qué días o movimientos corresponde (vive en detalle.js)
      // 019 (27-dic): la gerencia corrige, elimina y agrega días desde ese detalle; después se recarga el Resumen (cargar)
      if (window.DetalleResumen) window.DetalleResumen({ h, fill, sb, ok, clp, dmy, fmtMin, ger: esGer(), aviso, msgErr, recargar: cargar }, cuerpo.querySelector('.scroll table'), { res, per, ini, fin, par, vt, bfs, hant, empresa: S.empresa.id });
    }
    // 015: préstamos con la cuota del mes (N.º y saldo después de pagarla). Va por mes calendario, no por el corte del 25.
    function cardPrestamos(pres) {
      if (!pres || !pres.length) return null;
      const mmaa = f => String(f).slice(5, 7) + '-' + String(f).slice(0, 4);
      const conCuota = pres.filter(p => p.cuota_n != null || p.aviso), otros = pres.filter(p => p.cuota_n == null && !p.aviso);
      const BADGE = { 'última cuota': 'ok', vigente: '', pagado: 'ok', 'aún no parte': 'warn' };
      const linea = p => h('div', { class: 'item prestamo', 'data-persona': p.nombre },
        h('div', { class: 'row' }, h('strong', { class: 'grow' }, p.nombre), h('span', { class: 'badge ' + (BADGE[p.estado] ?? '') }, p.estado)),
        p.cuota_n != null ? h('div', { class: 'cuota' }, `Cuota ${p.cuota_n} de ${p.n_cuotas}: ${clp(p.cuota_mes)} · saldo después de esta cuota: ${clp(p.saldo)}`)
          : h('div', { class: 'cuota' }, p.estado === 'pagado' ? `Pagado completo (última cuota en ${mmaa(p.mes_ultima)}).` : `La primera cuota es en ${mmaa(p.mes_inicio)}.`),
        h('div', { class: 'muted' }, `Préstamo de ${clp(p.monto_total)} en ${p.n_cuotas} cuota(s) de ${clp(p.valor_cuota)}, de ${mmaa(p.mes_inicio)} a ${mmaa(p.mes_ultima)}.`),
        p.aviso && h('div', { class: 'msg err aviso-prestamo' }, p.aviso));
      return h('div', { class: 'card', id: 'card-prestamos' }, h('h3', {}, `Préstamos: cuota del mes (${conCuota.length})`),
        conCuota.length ? conCuota.map(linea) : h('p', { class: 'muted' }, 'Ningún préstamo tiene cuota este mes.'),
        otros.length > 0 && h('details', {}, h('summary', { style: 'min-height:40px;cursor:pointer' }, `Pagados o que aún no parten (${otros.length})`), otros.map(linea)),
        h('p', { class: 'muted' }, 'La cuota y el saldo van por mes calendario (la cuota 1 es el mes de inicio), no por el corte del día 25. La cuota del mes se carga abajo en «Anticipo, cuota o descuento del mes» como «Cuota de préstamo» y queda asociada sola al préstamo. Un préstamo nuevo todavía no se registra desde la app.'));
    }
    // Horas que no alcanzaron a entrar en el corte anterior: un total por persona, que se paga en el mes elegido (006)
    function formHorasAnt(trab, ini, filas) {
      const nom = id => (trab.find(t => t.id === id) || {}).nombre;
      const t = h('select', { 'aria-label': 'Persona de las horas anteriores' }, trab.map(x => h('option', { value: x.id }, x.nombre)));
      const hh = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 200, placeholder: 'Horas', 'aria-label': 'Horas anteriores' });
      const mm = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 59, step: 5, placeholder: 'Min', 'aria-label': 'Minutos anteriores' });
      const guardar = () => {
        const m = Number(hh.value || 0) * 60 + Number(mm.value || 0);
        if (!t.value || !Number.isInteger(m) || m < 1 || m > 12000) return aviso('Elige persona y un tiempo mayor que 0.', true);
        if (filas.some(f => f.trabajador_id === t.value)) return aviso('Esa persona ya tiene horas anteriores en este mes: quítalas antes de cargarlas de nuevo.', true);
        run(async () => { await ok(sb.from('horas_mes_anterior').insert({ trabajador_id: t.value, mes: ini, minutos: m })); aviso(`Horas del mes anterior guardadas: ${nom(t.value)}, ${fmtMin(m)}.`, false); await cargar(); });
      };
      return h('div', { class: 'card', id: 'card-horas-ant' }, h('h3', {}, 'Horas pendientes del mes anterior'),
        h('p', { class: 'muted' }, 'Las que no alcanzaron a entrar en el corte anterior. Se pagan como hora extra en el mes elegido arriba.'),
        filas.filter(f => nom(f.trabajador_id)).map(f => h('div', { class: 'row', style: 'margin:6px 0' }, h('span', { class: 'grow' }, `${nom(f.trabajador_id)} · ${fmtMin(f.minutos)}`),
          h('button', { class: 'btn sm sec', onclick: () => run(async () => { await ok(sb.from('horas_mes_anterior').delete().eq('id', f.id).select()); await cargar(); }) }, 'Quitar'))),
        h('div', { class: 'field' }, t), h('div', { class: 'inline' }, hh, 'h', mm, 'min'), h('button', { class: 'btn', onclick: guardar }, 'Guardar horas'));
    }
    // 27-dic (Pablo: NO bloquear, solo AVISAR): un bono fijo con el MISMO concepto dos veces para la misma persona se paga dos
    // veces. Mismo concepto = sin distinguir mayúsculas, tildes ni espacios de más. Cuenta solo si las fechas de los dos se
    // cruzan dentro del mes visto (las versiones de un «Cambiar monto» van una después de la otra: no avisan).
    function conceptoN(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
    function seCruzan(a, b, ini = '0000-01-01', fin = '9999-12-31') {   // fechas 'AAAA-MM-DD': se comparan como texto
      const desde = [a.vigente_desde, b.vigente_desde, ini].sort()[2], hasta = [a.vigente_hasta || '9999-12-31', b.vigente_hasta || '9999-12-31', fin].sort()[0];
      return desde <= hasta;
    }
    function nVeces(n) { return ({ 2: 'dos', 3: 'tres', 4: 'cuatro', 5: 'cinco' })[n] || String(n); }
    function yLista(l) { return l.length > 1 ? l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1] : l.join(''); }
    function bonosRepetidos(bfs, nom, ini, fin) {
      const grupos = new Map();
      for (const b of bfs) {
        if (!nom(b.trabajador_id) || b.vigente_desde > fin || (b.vigente_hasta && b.vigente_hasta < ini)) continue;
        const k = b.trabajador_id + '|' + conceptoN(b.nombre); grupos.set(k, [...(grupos.get(k) || []), b]);
      }
      const casos = [];
      for (const g of grupos.values()) {
        const rep = g.filter(a => g.some(b => b !== a && seCruzan(a, b, ini, fin)));
        if (rep.length > 1) casos.push({ persona: nom(rep[0].trabajador_id), concepto: rep[0].nombre, montos: rep.map(b => Number(b.monto)) });
      }
      return casos.sort((a, b) => a.persona.localeCompare(b.persona, 'es'));
    }
    function textoRepetido(c) {
      const n = nVeces(c.montos.length);
      return `Ojo: ${c.persona} tiene el bono «${c.concepto}» ${n} veces este mes (${yLista(c.montos.map(clp))}). Se pagarían los ${n}. Si es un error, elimina uno en Bonos.`;
    }
    // Bono: la gerencia elige fijo (todos los meses, con vigencia; tabla bonos_fijos) o variable (solo el mes; movimientos tipo bono)
    function formBono(trab, ini, fin, bfs, bvs) {
      const nom = id => (trab.find(t => t.id === id) || {}).nombre;
      const fijos = bfs.filter(b => nom(b.trabajador_id) && (!b.vigente_hasta || b.vigente_hasta >= ini));
      const vars = bvs.filter(b => nom(b.trabajador_id));
      const terminados = bfs.filter(b => nom(b.trabajador_id) && b.vigente_hasta && b.vigente_hasta < ini);
      const t = h('select', { 'aria-label': 'Persona del bono' }, trab.map(x => h('option', { value: x.id }, x.nombre)));
      const tb = h('select', { 'aria-label': 'Tipo de bono' }, h('option', { value: 'fijo' }, 'Fijo: todos los meses, con vigencia'), h('option', { value: 'variable' }, 'Variable: solo este mes'));
      const cpt = h('input', { type: 'text', placeholder: 'Concepto (ej. Bono de gestión)', maxlength: 80, 'aria-label': 'Concepto' });
      const m = h('input', { type: 'number', inputmode: 'numeric', min: 1, placeholder: 'Monto (mes completo)', 'aria-label': 'Monto del bono' });
      const desde = h('input', { type: 'date', value: ini, 'aria-label': 'Vigente desde' }); const hasta = h('input', { type: 'date', 'aria-label': 'Vigente hasta (opcional)' });
      const pr = h('input', { type: 'checkbox', checked: true, 'aria-label': 'Se prorratea por días pagados', style: 'width:auto;min-height:0' });
      const og = h('select', { 'aria-label': 'Origen' }, h('option', { value: 'instruccion_gerencia' }, 'Instrucción de la gerencia'), h('option', { value: 'contrato' }, 'Contrato'), h('option', { value: 'anexo' }, 'Anexo'));
      const soloFijo = h('div', {}, h('div', { class: 'field' }, h('label', {}, 'Vigente desde'), desde), h('div', { class: 'field' }, h('label', {}, 'Vigente hasta (opcional)'), hasta),
        h('label', { class: 'row', style: 'margin:0 0 10px' }, pr, 'Se prorratea por días pagados'), h('div', { class: 'field' }, og));
      tb.addEventListener('change', () => { soloFijo.hidden = tb.value !== 'fijo'; });
      // 27-dic: si el bono fijo nuevo repite el concepto de otro de la misma persona con fechas que se cruzan, se avisa y se pide
      // «¿Guardar igual?» antes de guardar (no se bloquea). Se guarda exactamente lo revisado; si se cambia un dato, el paso se cierra.
      const conf = h('div');
      [t, tb, cpt, m, desde, hasta, pr, og].forEach(e => { e.addEventListener('input', () => fill(conf)); e.addEventListener('change', () => fill(conf)); });
      const insertar = async x => {
        if (x.tipo === 'fijo') await ok(sb.from('bonos_fijos').insert({ trabajador_id: x.tid, nombre: x.c, monto: x.v, prorratea: x.pr, vigente_desde: x.desde, vigente_hasta: x.hasta, origen: x.og }));
        else await ok(sb.from('movimientos').insert({ trabajador_id: x.tid, mes: ini, tipo: 'bono', monto: x.v, concepto: x.c }));
        aviso(`Bono ${x.tipo} guardado: ${x.c} ${clp(x.v)}.`, false); await cargar();
      };
      const pedirConfirmacion = (x, ya) => {
        const dsc = b => `${clp(b.monto)} desde el ${dmy(b.vigente_desde)}${b.vigente_hasta ? ' hasta el ' + dmy(b.vigente_hasta) : ', sin término'}`;
        const yaRepetido = ya.some(a => ya.some(b => b !== a && seCruzan(a, b, x.desde, x.hasta || undefined)));
        fill(conf, h('div', { class: 'msg aviso', id: 'confirmar-bono-repetido', role: 'alert', style: 'margin-top:10px' },
          h('strong', {}, 'Ojo:'), ` ${nom(x.tid)} ya tiene el bono «${ya[0].nombre}» (${ya.map(dsc).join('; ')}). Si guardas este (${clp(x.v)} desde el ${dmy(x.desde)}), `
            + (yaRepetido ? 'tendría ese bono más de dos veces y se pagarían todos. ' : 'tendría ese bono dos veces y se pagarían los dos. ')
            + 'Si solo cambió el monto, usa «Cambiar monto» en el bono que ya tiene. ',
          h('strong', {}, 'Ya tiene este bono. ¿Guardar igual?'),
          h('div', { class: 'row', style: 'margin-top:8px' },
            h('button', { class: 'btn sm', onclick: e => { e.currentTarget.disabled = true; fill(conf); run(() => insertar(x)); } }, 'Sí, guardar igual'),
            h('button', { class: 'btn sm sec', onclick: () => fill(conf) }, 'No, cancelar'))));
      };
      const guardar = () => {
        fill(conf);
        const v = Number(m.value), c = cpt.value.trim();
        if (!t.value || !c || !Number.isInteger(v) || v < 1) return aviso('Bono: elige persona, escribe el concepto y un monto entero mayor que 0.', true);
        if (tb.value === 'fijo' && (!desde.value || (hasta.value && hasta.value < desde.value))) return aviso('Bono fijo: revisa las fechas de vigencia.', true);
        const x = { tipo: tb.value, tid: t.value, c, v, pr: pr.checked, desde: desde.value, hasta: hasta.value || null, og: og.value };
        run(async () => {
          if (x.tipo === 'fijo') {
            const ya = (await ok(sb.from('bonos_fijos').select('*').eq('trabajador_id', x.tid).order('vigente_desde')))
              .filter(b => conceptoN(b.nombre) === conceptoN(x.c) && seCruzan(b, { vigente_desde: x.desde, vigente_hasta: x.hasta }));
            if (ya.length) return pedirConfirmacion(x, ya);
          }
          await insertar(x);
        });
      };
      // 017: el aviso del último cambio va junto al bono (después de recargar); los cambios ya programados para meses siguientes
      // (versiones que parten después de este mes) se piden aparte y se muestran bajo su bono
      const progs = new Map(), items = fijos.map(b => itemBonoFijo(b, nom, ini, fin, progs));
      const avTop = avisoBono && !avisoBono.visto && h('div', { class: 'msg ' + (avisoBono.err ? 'err' : 'ok'), id: 'aviso-bono', role: 'status' }, avisoBono.texto);
      avisoBono = null;
      if (fijos.length) ok(sb.from('bonos_fijos').select('*').gte('vigente_desde', primeroMesSig(ini)).order('vigente_desde')).then(fut => {
        for (const b of fijos) {
          const cad = []; let cur = b, sig;
          while (cur.vigente_hasta && (sig = fut.filter(x => x.trabajador_id === b.trabajador_id && x.vigente_desde === masDias(cur.vigente_hasta, 1)).sort((x, y) => (x.nombre === cur.nombre ? -1 : 0) - (y.nombre === cur.nombre ? -1 : 0))[0]) && cad.length < 12) { cad.push(sig); cur = sig; }
          if (cad.length) fill(progs.get(b.id), 'Cambio ya programado: ' + cad.map(x => `desde el ${dmy(x.vigente_desde)} queda en ${clp(x.monto)}`).join('; ') + '.');
        }
      }).catch(() => {});
      // 018: versiones eliminadas (solo lectura). Si la 018 aún no está aplicada, la tabla no existe y no se muestra nada.
      const elimBox = h('div');
      ok(sb.from('bonos_fijos_eliminados').select('*').order('eliminado_en', { ascending: false })).then(el => {
        el = el.filter(x => nom(x.trabajador_id));
        if (el.length) fill(elimBox, h('details', { id: 'bonos-eliminados', style: 'margin-top:10px' }, h('summary', { style: 'min-height:40px;cursor:pointer' }, `Bonos fijos eliminados (${el.length})`),
          el.map(x => h('div', { class: 'muted bono-eliminado', style: 'margin:4px 0' }, `${nom(x.trabajador_id)} · ${x.nombre} · ${clp(x.monto)} · ${dmy(x.vigente_desde)} → ${x.vigente_hasta ? dmy(x.vigente_hasta) : 'sin término'}`
            + ` · eliminado el ${dmy(fechaCl(x.eliminado_en))}` + (x.anterior_id ? ' (la versión anterior volvió a cubrir esas fechas)' : '')))));
      }).catch(() => {});
      return h('div', { class: 'card', id: 'card-bono' }, h('h3', {}, 'Bonos'),
        h('p', { class: 'muted' }, 'Fijo: se paga cada mes mientras esté vigente (prorrateado por días si corresponde). Variable: solo en el mes elegido arriba.'),
        h('div', { class: 'field' }, t), h('div', { class: 'field' }, tb), h('div', { class: 'field' }, cpt), h('div', { class: 'field' }, m), soloFijo,
        h('button', { class: 'btn', onclick: guardar }, 'Guardar bono'), conf,
        h('h3', { style: 'margin-top:14px' }, `Bonos fijos vigentes (${fijos.length})`), avTop,
        fijos.length ? items : h('div', { class: 'muted' }, 'Ninguno.'),
        h('h3', { style: 'margin-top:10px' }, `Bonos variables del mes (${vars.length})`),
        vars.length ? vars.map(b => h('div', { class: 'muted', style: 'margin:4px 0' }, `${nom(b.trabajador_id)} · ${b.concepto || 'sin concepto'} · ${clp(b.monto)}`)) : h('div', { class: 'muted' }, 'Ninguno.'),
        vars.length > 0 && h('p', { class: 'muted' }, 'Para corregir un bono variable: «Corregir anticipos, cuotas, descuentos y bonos variables», más abajo.'),
        terminados.length > 0 && h('details', { style: 'margin-top:10px' }, h('summary', { style: 'min-height:40px;cursor:pointer' }, `Historial: bonos fijos terminados (${terminados.length})`),
          terminados.map(b => h('div', { class: 'muted', style: 'margin:4px 0' }, `${nom(b.trabajador_id)} · ${b.nombre} · ${clp(b.monto)} · ${dmy(b.vigente_desde)} → ${dmy(b.vigente_hasta)}`))),
        elimBox);
    }
    // Bono fijo (005): no se sobrescribe. «Terminar» pone la fecha de término; «Cambiar monto» crea una versión nueva desde una fecha;
    // «Eliminar» (018) quita una versión creada por error, con confirmación y registro.
    // 017: el cambio rige desde el DÍA 1 de un mes (la base lo exige) y parte en el mes que se está viendo (antes proponía el mes
    // siguiente y el mes visto seguía igual). Se muestra el efecto, se confirma antes de guardar y el aviso queda junto al bono.
    const mesTxt = f => new Date(String(f).slice(0, 10) + 'T12:00:00').toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
    let avisoBono = null;   // { tid, texto }: aviso del último cambio, se muestra en la tarjeta de Bonos después de recargar
    function itemBonoFijo(b, nom, ini, fin, progs) {
      const acc = h('div');
      const terminar = () => {
        const f = h('input', { type: 'date', value: fin, 'aria-label': 'Termina el' });
        fill(acc, h('div', { class: 'sub', id: 'form-terminar-bono' }, h('div', { class: 'field' }, h('label', {}, 'Último día que se paga'), f),
          h('button', { class: 'btn sm', onclick: () => { if (!f.value) return aviso('Falta la fecha de término.', true);
            run(async () => { await ok(sb.rpc('terminar_bono_fijo', { p_bono: b.id, p_hasta: f.value })); const texto = `Bono «${b.nombre}» terminado el ${dmy(f.value)} (queda en el historial).`;
              avisoBono = { tid: b.trabajador_id, texto }; aviso(texto, false); await cargar(); }); } }, 'Confirmar término')));
      };
      const cambiar = () => {
        // meses posibles (siempre día 1): desde el mes visto —o el siguiente al inicio del bono, si partió este mes— mientras siga vigente
        const meses = []; for (let f = b.vigente_desde >= ini ? primeroMesSig(b.vigente_desde) : ini; meses.length < 13 && (!b.vigente_hasta || f <= b.vigente_hasta); f = primeroMesSig(f)) meses.push(f);
        if (!meses.length) return fill(acc, h('div', { class: 'sub msg aviso', id: 'form-cambiar-bono' }, `Este bono termina el ${dmy(b.vigente_hasta)}: en este mes no queda un día 1 desde el cual cambiarlo. Si desde el mes siguiente sigue con otro monto (cambio ya programado), ese monto se cambia viendo ese mes. Si el monto se anotó mal, puedes eliminar esta versión («Eliminar») y volver a hacer el cambio.`));
        const d = h('select', { 'aria-label': 'Nuevo monto desde' }, meses.map(f => h('option', { value: f }, `${dmy(f)} (${mesTxt(f)})`)));
        const m = h('input', { type: 'number', inputmode: 'numeric', min: 1, value: b.monto, 'aria-label': 'Nuevo monto' });
        const c = h('input', { type: 'text', maxlength: 80, value: b.nombre, 'aria-label': 'Concepto del bono' });
        const efecto = h('p', { class: 'muted', id: 'bono-efecto' }), conf = h('div'), error = h('div', { class: 'msg err', role: 'alert', hidden: true });
        const malo = t => { fill(conf); error.textContent = t; error.hidden = false; aviso(t, true); };
        const nuevo = () => { const v = Number(m.value); return m.value !== '' && Number.isInteger(v) && v > 0 ? v : null; };
        const pintar = () => { const f = d.value, y = nuevo() == null ? '—' : clp(nuevo());
          fill(efecto, f === ini ? `${cap(mesTxt(ini))} queda en ${y} desde el ${dmy(f)}. Hasta el ${dmy(masDias(f, -1))} sigue con ${clp(b.monto)} (los meses anteriores no cambian).`
            : `Este mes (${mesTxt(ini)}) sigue con ${clp(b.monto)} hasta el ${dmy(masDias(f, -1))}; desde el ${dmy(f)} queda en ${y}.`); };
        d.addEventListener('change', pintar); m.addEventListener('input', pintar); pintar();
        const confirmar = async (btn, v, cc) => {
          btn.disabled = true; const f = d.value;
          try {
            const nid = await ok(sb.rpc('cambiar_bono_fijo', { p_bono: b.id, p_desde: f, p_nombre: cc, p_monto: v, p_prorratea: b.prorratea, p_origen: b.origen }));
            if (!nid) throw new Error('la base no devolvió la versión nueva del bono (no quedó guardado)');
            const cie = await ok(sb.from('cierres').select('mes,version').eq('empresa_id', S.empresa.id).gte('mes', f).order('mes')).catch(() => []);
            const texto = `Guardado: el bono «${cc}» de ${nom(b.trabajador_id)} queda en ${clp(v)} desde el ${dmy(f)}. `
              + (f === ini ? `${cap(mesTxt(ini))} ya se calcula con ${clp(v)}.` : `Este mes (${mesTxt(ini)}) sigue con ${clp(b.monto)}; el cambio se ve desde ${mesTxt(f)}.`)
              + (cie.length ? ` Ojo: ${[...new Set(cie.map(x => mesTxt(x.mes)))].join(', ')} ya tiene cierre: hay que volver a cerrar.` : '');
            avisoBono = { tid: b.trabajador_id, texto, cambio: true }; aviso(texto, false); await cargar();
          } catch (e) { btn.disabled = false; malo(msgErr(e)); }
        };
        const revisar = () => {
          error.hidden = true; const v = nuevo(), cc = c.value.trim();
          if (v == null || !cc) return malo('Escribe el concepto y un monto entero mayor que 0.');
          if (v === b.monto && cc === b.nombre) return malo('No cambiaste ni el monto ni el concepto.');
          fill(conf, h('div', { class: 'msg aviso', id: 'confirmar-bono', role: 'alert' },
            `Vas a cambiar el bono «${cc}» de ${nom(b.trabajador_id)} de ${clp(b.monto)} a ${clp(v)} desde el ${dmy(d.value)}. ¿Confirmas?`,
            h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn sm', onclick: e => confirmar(e.currentTarget, v, cc) }, 'Sí, cambiar'),
              h('button', { class: 'btn sm sec', onclick: () => fill(conf) }, 'No, volver'))));
        };
        fill(acc, h('div', { class: 'sub', id: 'form-cambiar-bono' }, h('div', { class: 'field' }, h('label', {}, 'Desde (siempre el día 1 de un mes)'), d),
          h('div', { class: 'field' }, h('label', {}, 'Monto (mes completo)'), m), h('div', { class: 'field' }, h('label', {}, 'Concepto'), c),
          b.vigente_desde >= ini && h('p', { class: 'muted' }, `Este bono partió el ${dmy(b.vigente_desde)}: un cambio rige desde el mes siguiente. Si el monto se anotó mal desde el inicio, puedes eliminar esta versión («Eliminar») y volver a crearla.`),
          efecto, h('button', { class: 'btn sm', onclick: revisar }, 'Guardar cambio'), error, conf));
      };
      // 018 (Pablo, 27-dic): eliminar UNA versión creada por error. La versión anterior (mismo concepto, termina el día antes)
      // vuelve a cubrir sus fechas (deshace el cambio); sin anterior, esas fechas dejan de pagar esta versión. Si rige en meses
      // ya cerrados, se dice cuáles y se confirma (después hay que volver a cerrar). Queda en «Bonos fijos eliminados».
      const eliminar = () => {
        const error = h('div', { class: 'msg err', role: 'alert', hidden: true }), caja = h('div', {}, h('p', { class: 'muted' }, 'Revisando…'));
        const malo = t => { fill(caja); error.textContent = t; error.hidden = false; aviso(t, true); };
        fill(acc, h('div', { class: 'sub', id: 'form-eliminar-bono' }, caja, error));
        const hasta = b.vigente_hasta ? `hasta el ${dmy(b.vigente_hasta)}` : 'sin término';
        const borrar = async (btn, conCierre) => {
          btn.disabled = true;
          try {
            const d = await ok(sb.rpc('eliminar_bono_fijo', { p_bono: b.id, p_confirmo_cierre: conCierre }));
            const r = Array.isArray(d) ? d[0] : d;
            if (!r || r.id !== b.id) throw new Error('la base no devolvió el bono eliminado (no se eliminó)');
            const texto = `Eliminado: el bono fijo «${b.nombre}» de ${nom(b.trabajador_id)} (${clp(b.monto)} desde el ${dmy(b.vigente_desde)}). `
              + (r.anterior_id ? `La versión anterior (${clp(r.anterior_monto)}) vuelve a regir ${r.anterior_hasta ? 'hasta el ' + dmy(r.anterior_hasta) : 'sin término'}. ` : '')
              + 'Queda en «Bonos fijos eliminados».' + (r.meses_cerrados ? ` Regía en meses ya cerrados (${r.meses_cerrados}): hay que volver a cerrarlos en la pestaña Cierre.` : '');
            avisoBono = { tid: b.trabajador_id, texto, eliminado: true }; aviso(texto, false); await cargar();
          } catch (e) { btn.disabled = false; malo(msgErr(e)); }
        };
        (async () => {
          const [ant, cie] = await Promise.all([
            ok(sb.from('bonos_fijos').select('*').eq('trabajador_id', b.trabajador_id).eq('nombre', b.nombre).eq('vigente_hasta', masDias(b.vigente_desde, -1))),
            ok(sb.from('cierres').select('mes,version').eq('empresa_id', S.empresa.id).gte('mes', b.vigente_desde.slice(0, 7) + '-01').order('mes'))]);
          if (ant.length > 1) return malo(`Hay ${ant.length} versiones anteriores de este bono que terminan el ${dmy(masDias(b.vigente_desde, -1))}: no se sabe cuál sigue. Avisa a Pablo (se corrige por SQL).`);
          const a = ant[0], cerrados = [...new Set(cie.filter(c => !b.vigente_hasta || c.mes <= b.vigente_hasta).map(c => mesTxt(c.mes)))];
          fill(caja, h('div', { class: 'msg aviso', id: 'confirmar-eliminar-bono', role: 'alert' },
            `Vas a ELIMINAR el bono fijo «${b.nombre}» de ${nom(b.trabajador_id)}: ${clp(b.monto)} desde el ${dmy(b.vigente_desde)} ${hasta}. `
              + (a ? `La versión anterior (${clp(a.monto)} desde el ${dmy(a.vigente_desde)}) vuelve a regir ${b.vigente_hasta ? 'hasta el ' + dmy(b.vigente_hasta) : 'sin término'}. `
                   : `No hay una versión anterior que la reemplace: esas fechas dejan de pagar estos ${clp(b.monto)}. `)
              + 'No se puede deshacer desde la app; queda en el historial.'
              + (cerrados.length ? ` Ojo: rige en meses ya cerrados (${cerrados.join(', ')}): después hay que volver a cerrarlos.` : '') + ' ¿Confirmas?',
            h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn sm', onclick: e => borrar(e.currentTarget, cerrados.length > 0) }, 'Sí, eliminar'),
              h('button', { class: 'btn sm sec', onclick: () => fill(acc) }, 'No, volver'))));
        })().catch(e => malo(msgErr(e)));
      };
      const pe = h('div', { class: 'muted bono-prog' }); progs.set(b.id, pe);
      const av = avisoBono && avisoBono.tid === b.trabajador_id && !avisoBono.visto ? (avisoBono.visto = true, avisoBono) : null;
      return h('div', { class: 'item', 'data-bono': b.nombre, 'data-bono-id': b.id },
        h('div', { class: 'row', style: 'margin:4px 0' }, h('span', { class: 'grow' }, `${nom(b.trabajador_id)} · ${b.nombre}`), h('strong', { class: 'monto-mes' }, `${clp(b.monto)} en ${mesTxt(ini)}`)),
        h('div', { class: 'muted' }, `desde ${dmy(b.vigente_desde)}${b.vigente_hasta ? ' hasta ' + dmy(b.vigente_hasta) : ''}${b.prorratea ? '' : ' · sin prorrateo'}`), pe,
        av && h('div', { class: 'msg ok', id: 'aviso-bono', role: 'status' }, av.texto),
        h('div', { class: 'row' }, h('button', { class: 'btn sm sec', onclick: terminar }, 'Terminar'), h('button', { class: 'btn sm sec', onclick: cambiar }, 'Cambiar monto'),
          h('button', { class: 'btn sm sec', onclick: eliminar }, 'Eliminar')), acc);
    }
    function formMov(trab, ini) {
      const t = h('select', { 'aria-label': 'Persona' }, trab.map(x => h('option', { value: x.id }, x.nombre)));
      const tp = h('select', { 'aria-label': 'Tipo' }, h('option', { value: 'anticipo' }, 'Anticipo / quincena'), h('option', { value: 'cuota_prestamo' }, 'Cuota de préstamo'), h('option', { value: 'descuento' }, 'Otro descuento'));
      const m = h('input', { type: 'number', inputmode: 'numeric', min: 1, placeholder: 'Monto', 'aria-label': 'Monto' }); const n = h('input', { type: 'text', placeholder: 'Nota (opcional)', maxlength: 120, 'aria-label': 'Nota' });
      return h('div', { class: 'card' }, h('h3', {}, 'Anticipo, cuota o descuento del mes'), h('div', { class: 'field' }, t), h('div', { class: 'field' }, tp), h('div', { class: 'field' }, m), h('div', { class: 'field' }, n),
        h('button', { class: 'btn', onclick: () => { const v = Number(m.value); if (!t.value || !Number.isInteger(v) || v < 1) return aviso('Elige persona y un monto entero mayor que 0.', true); run(async () => { await ok(sb.from('movimientos').insert({ trabajador_id: t.value, mes: ini, tipo: tp.value, monto: v, nota: n.value.trim() || null })); m.value = ''; n.value = ''; aviso('Guardado.', false); await cargar(); }); } }, 'Guardar'));
    }
    // 017: corregir anticipos, cuotas, descuentos y bonos variables del mes: solo monto y nota (la persona, el mes y el tipo no
    // cambian). Se confirma antes de guardar y la base guarda el monto anterior (movimientos_historial). Con el mes ya cerrado
    // también se corrige (gerente y admin; la encargada nunca), pero hay que volver a cerrar. El aguinaldo pagado es solo
    // informativo: no aparece aquí.
    // 018 (Pablo, 27-dic): también se ELIMINAN (botón «Eliminar», con confirmación). Lo eliminado queda en el historial
    // (movimientos_historial, accion 'eliminado') y se ve en «Eliminados este mes». La app comprueba que la base devolvió la fila.
    const TIPO_MOV = { anticipo: 'Anticipo / quincena', cuota_prestamo: 'Cuota de préstamo', descuento: 'Otro descuento', bono: 'Bono variable' };
    const ART_MOV = { anticipo: 'el anticipo / quincena', cuota_prestamo: 'la cuota de préstamo', descuento: 'el descuento', bono: 'el bono variable' };
    let avisoMov = null;   // { id, texto, cierre }: aviso de la última corrección, junto al movimiento, después de recargar
    let avisoMovElim = null;   // { texto, cierre }: aviso de la última eliminación (el movimiento ya no está: va arriba de la lista)
    function cardMovimientos(trab, ini) {
      const nom = id => (trab.find(t => t.id === id) || {}).nombre;
      const caja = h('div', {}, h('p', { class: 'muted' }, 'Cargando…'));
      const av = avisoMov; avisoMov = null;
      const avE = avisoMovElim; avisoMovElim = null;
      (async () => {
        const [movs, cie] = await Promise.all([
          ok(sb.from('movimientos').select('*').eq('mes', ini).in('tipo', Object.keys(TIPO_MOV))),
          ok(sb.from('cierres').select('version').eq('empresa_id', S.empresa.id).eq('mes', ini).order('version', { ascending: false }))]);
        const orden = Object.keys(TIPO_MOV);
        const lista = movs.filter(x => nom(x.trabajador_id))
          .sort((a, b) => nom(a.trabajador_id).localeCompare(nom(b.trabajador_id), 'es') || orden.indexOf(a.tipo) - orden.indexOf(b.tipo) || a.monto - b.monto);
        const hist = lista.length ? await ok(sb.from('movimientos_historial').select('*').in('movimiento_id', lista.map(x => x.id)).order('cambiado_en')).catch(() => []) : [];
        // 018: si la columna accion aún no existe (018 sin aplicar), la consulta falla y no se muestra la lista
        const elim = (await ok(sb.from('movimientos_historial').select('*').eq('mes', ini).eq('accion', 'eliminado').order('cambiado_en')).catch(() => []))
          .filter(y => nom(y.trabajador_id) && TIPO_MOV[y.tipo]);
        const ver = cie.length ? cie[0].version : null;
        fill(caja, ver && h('div', { class: 'msg aviso', id: 'movs-cierre' }, `Este mes ya tiene cierre (versión ${ver}). Puedes corregir o eliminar igual, pero después hay que volver a cerrar el mes en la pestaña Cierre.`),
          avE && h('div', { class: 'msg ' + (avE.cierre ? 'aviso' : 'ok'), id: 'aviso-mov-elim', role: 'status' }, avE.texto),
          lista.length ? lista.map(x => itemMov(x, nom, ver, hist.filter(y => y.movimiento_id === x.id && y.accion !== 'eliminado'), av && av.id === x.id ? av : null, ini))
            : h('p', { class: 'muted' }, 'No hay anticipos, cuotas, descuentos ni bonos variables cargados este mes.'),
          elim.length > 0 && h('details', { id: 'movs-eliminados', style: 'margin-top:10px' }, h('summary', { style: 'min-height:40px;cursor:pointer' }, `Eliminados este mes (${elim.length})`),
            elim.map(y => h('div', { class: 'muted mov-eliminado' }, `${nom(y.trabajador_id)} · ${TIPO_MOV[y.tipo]} · ${clp(y.monto_anterior)}`
              + (y.concepto ? ' · ' + y.concepto : '') + (y.nota_anterior ? ' · ' + y.nota_anterior : '') + ` · eliminado el ${dmy(fechaCl(y.cambiado_en))}`))));
      })().catch(e => fill(caja, h('div', { class: 'msg err' }, msgErr(e))));
      return h('div', { class: 'card', id: 'card-movs' }, h('h3', {}, 'Corregir anticipos, cuotas, descuentos y bonos variables'),
        h('p', { class: 'muted' }, 'Los del mes elegido arriba. Se corrige el monto y la nota (la persona, el mes y el tipo no se cambian) o se elimina. Queda guardado lo anterior y lo eliminado.'), caja);
    }
    function itemMov(x, nom, ver, hist, av, ini) {
      const acc = h('div'), quien = nom(x.trabajador_id), tipo = TIPO_MOV[x.tipo].toLowerCase();
      // 018: eliminar con confirmación; si la base no devuelve la fila borrada, no se eliminó
      const eliminar = () => {
        const error = h('div', { class: 'msg err', role: 'alert', hidden: true });
        const borrar = async btn => {
          btn.disabled = true;
          try {
            const d = await ok(sb.rpc('eliminar_movimiento', { p_id: x.id }));
            const r = Array.isArray(d) ? d[0] : d;
            if (!r || r.id !== x.id) throw new Error('la base no devolvió el movimiento eliminado (no se eliminó)');
            const texto = `Eliminado: ${ART_MOV[x.tipo]} de ${clp(r.monto)} de ${quien}. Queda en «Eliminados este mes».`
              + (r.cierre_version ? ` Este mes ya estaba cerrado (versión ${r.cierre_version}): hay que volver a cerrar en la pestaña Cierre.` : '');
            avisoMovElim = { texto, cierre: !!r.cierre_version }; aviso(texto, false); await cargar();
          } catch (e) { btn.disabled = false; error.textContent = msgErr(e); error.hidden = false; aviso(msgErr(e), true); }
        };
        fill(acc, h('div', { class: 'sub form-eliminar-mov' }, h('div', { class: 'msg aviso', id: 'confirmar-eliminar-mov', role: 'alert' },
          `Vas a ELIMINAR ${ART_MOV[x.tipo]} de ${clp(x.monto)} de ${quien} de ${mesTxt(ini)}` + (x.nota ? ` («${x.nota}»)` : '') + '. No se puede deshacer desde la app; queda en el historial.'
            + (x.tipo === 'cuota_prestamo' && x.prestamo_id ? ' Su préstamo va a avisar que falta la cuota de este mes.' : '')
            + (ver ? ` Este mes ya tiene cierre (versión ${ver}): después hay que volver a cerrar.` : '') + ' ¿Confirmas?',
          h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn sm', onclick: e => borrar(e.currentTarget) }, 'Sí, eliminar'),
            h('button', { class: 'btn sm sec', onclick: () => fill(acc) }, 'No, volver'))), error));
      };
      const editar = () => {
        const m = h('input', { type: 'number', inputmode: 'numeric', min: 1, value: x.monto, 'aria-label': 'Monto corregido' });
        const n = h('input', { type: 'text', maxlength: 300, value: x.nota || '', 'aria-label': 'Nota corregida' });
        const conf = h('div'), error = h('div', { class: 'msg err', role: 'alert', hidden: true });
        const malo = t => { fill(conf); error.textContent = t; error.hidden = false; };
        const guardar = async (btn, v, nt) => {
          btn.disabled = true;
          try {
            const d = await ok(sb.rpc('editar_movimiento', { p_id: x.id, p_monto: v, p_nota: nt || null }));
            const r = Array.isArray(d) ? d[0] : d;   // como «Anular» de consumos: si la base no devuelve la fila, no quedó guardado
            if (!r || r.id !== x.id) throw new Error('la base no devolvió el movimiento corregido (no quedó guardado)');
            const texto = `Corregido: ${tipo} de ${quien}, ${clp(r.monto_anterior)} → ${clp(r.monto)}.`
              + (r.cierre_version ? ` El cierre de este mes ya existe (versión ${r.cierre_version}): hay que volver a cerrar en la pestaña Cierre.` : '');
            avisoMov = { id: x.id, texto, cierre: !!r.cierre_version }; aviso(texto, false); await cargar();
          } catch (e) { btn.disabled = false; malo(msgErr(e)); aviso(msgErr(e), true); }
        };
        const revisar = () => {
          error.hidden = true; const v = Number(m.value), nt = n.value.trim();
          if (m.value === '' || !Number.isInteger(v) || v < 1) return malo('El monto debe ser un número entero mayor que 0.');
          if (v === x.monto && nt === (x.nota || '').trim()) return malo('No cambiaste nada.');
          fill(conf, h('div', { class: 'msg aviso', id: 'confirmar-mov', role: 'alert' },
            `Vas a cambiar ${tipo} de ${quien} de ${clp(x.monto)} a ${clp(v)}` + (nt !== (x.nota || '').trim() ? ` y la nota a «${nt || 'sin nota'}»` : '') + '. ¿Confirmas?'
              + (ver ? ` Este mes ya tiene cierre (versión ${ver}): después hay que volver a cerrar.` : ''),
            h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn sm', onclick: e => guardar(e.currentTarget, v, nt) }, 'Sí, guardar corrección'),
              h('button', { class: 'btn sm sec', onclick: () => fill(conf) }, 'No, volver'))));
        };
        fill(acc, h('div', { class: 'sub form-mov' }, h('div', { class: 'field' }, h('label', {}, 'Monto'), m), h('div', { class: 'field' }, h('label', {}, 'Nota'), n),
          h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: revisar }, 'Revisar corrección'), h('button', { class: 'btn sm sec', onclick: () => fill(acc) }, 'Cancelar')), error, conf));
      };
      return h('div', { class: 'item mov', 'data-mov': x.id, 'data-persona': quien, 'data-tipo': x.tipo },
        h('div', { class: 'row' }, h('strong', { class: 'grow' }, quien), h('span', { class: 'badge' }, TIPO_MOV[x.tipo])),
        h('div', { class: 'row' }, h('span', { class: 'grow monto-mov' }, clp(x.monto) + (x.tipo === 'bono' ? ' · ' + (x.concepto || 'sin concepto') : '') + (x.nota ? ' · ' + x.nota : '')),
          h('button', { class: 'btn sm sec', onclick: editar }, 'Editar'), h('button', { class: 'btn sm sec', onclick: eliminar }, 'Eliminar')),
        hist.map(y => h('div', { class: 'muted hist-mov' }, `Corregido el ${dmy(fechaCl(y.cambiado_en))}: antes ${clp(y.monto_anterior)}`
          + ((y.nota_anterior || '') !== (y.nota_nueva || '') ? ` (nota anterior: «${y.nota_anterior || 'sin nota'}»)` : '') + '.')),
        av && h('div', { class: 'msg ' + (av.cierre ? 'aviso' : 'ok'), id: 'aviso-mov', role: 'status' }, av.texto), acc);
    }
    function formTurno(vt) {
      const d = h('input', { type: 'date', value: hoy(), 'aria-label': 'Vigente desde' }); const a = h('input', { type: 'number', inputmode: 'numeric', min: 0, placeholder: 'Turno normal', 'aria-label': 'Valor turno normal' }); const b = h('input', { type: 'number', inputmode: 'numeric', min: 0, placeholder: 'Turno fin de semana', 'aria-label': 'Valor turno fin de semana' });
      return h('div', { class: 'card' }, h('h3', {}, 'Valor del turno extra'), h('p', { class: 'muted' }, 'Cada valor rige desde su fecha: cambiarlo no altera los meses anteriores.'),
        vt.map(x => h('div', { style: 'margin:6px 0' }, h('strong', {}, 'Desde ' + x.vigente_desde), h('div', { class: 'muted' }, `normal ${clp(x.valor_normal)} · fin de semana ${clp(x.valor_finde)}`))),
        h('div', { class: 'field', style: 'margin-top:10px' }, h('label', {}, 'Nuevo valor desde'), d), h('div', { class: 'field' }, a), h('div', { class: 'field' }, b),
        h('button', { class: 'btn', onclick: () => { const x = Number(a.value), y = Number(b.value); if (!d.value || a.value === '' || b.value === '' || !(x >= 0) || !(y >= 0)) return aviso('Completa la fecha y los dos valores.', true); run(async () => { await ok(sb.from('valores_turno').upsert({ empresa_id: S.empresa.id, vigente_desde: d.value, valor_normal: x, valor_finde: y }, { onConflict: 'empresa_id,vigente_desde' })); aviso('Valor de turno guardado.', false); await cargar(); }); } }, 'Guardar valor'));
    }
    await run(cargar);
  }

  iniciar();
})();
