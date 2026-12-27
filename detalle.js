/* Resumen (solo gerencia): detalle de cada cifra (Pablo, 26-dic). Las cifras subrayadas (asistencia, ausencias, licencias,
   horas extra, horas del mes anterior, feriado, domingos, turnos, bonos, consumo, anticipos, cuotas, otros descuentos) se tocan
   y se abre, debajo de la fila, a qué días o movimientos corresponden. Otro toque (o «Cerrar», o Esc) lo cierra.
   - Lee las tablas de ESA persona recién al tocarla (pocas filas: no choca con el tope de 1000 filas de la API) y las guarda
     mientras el Resumen siga abierto. Mismo periodo de corte que el Resumen (periodo_pago, día 25) y mismas reglas que
     resumen_mensual: si la suma del detalle no calza con la cifra del Resumen, lo dice en rojo (nunca se esconde).
   - 016 (pagado_fuera): lo ya pagado fuera de la plataforma no se cuenta y se muestra aparte. La consulta pide «*»: funciona
     con o sin esa columna (sin ella las filas no traen el campo y nada queda fuera).
   - 019 (Pablo, 27-dic): en asistencia, domingos, ausencias, horas extra, feriado y turnos, la gerencia CORRIGE, ELIMINA y
     AGREGA días desde el mismo detalle («Corregir o agregar días»), aunque la fecha sea antigua o el mes esté cerrado. Cada
     cambio se confirma antes, lo hace la base (editar_registro / eliminar_registro / agregar_registro: si no devuelve la
     fila, no quedó guardado), queda en registros_historial, y el Resumen se recarga y vuelve a abrir este detalle (la suma
     se vuelve a comparar). Lo marcado «pagado fuera» y los días de licencia o permiso sin goce no se tocan aquí. Las cifras
     en 0 de esas columnas también se tocan (para agregar un día a quien no tiene ninguno).
   app.js solo lo llama al pintar el Resumen y le pasa sus utilidades en ctx. */
(g => {
  const SEM = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const dow = f => new Date(f + 'T12:00:00Z').getUTCDay();
  const dia = f => `${SEM[dow(f)]} ${f.slice(8, 10)}-${f.slice(5, 7)}`;
  const diaSig = f => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
  const hoyCl = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
  const num = v => Number(v || 0);
  const suma = (filas, f) => filas.reduce((s, x) => s + num(typeof f === 'function' ? f(x) : x[f]), 0);
  // 016 (supabase/016_pagado_fuera.sql): con pagado_fuera = true, resumen_mensual deja de contar las horas extra (aprobadas y
  // por aprobar), los turnos extra, el recargo de domingo y (Pablo, 26-dic: «esos días ya fueron pagados») los días con
  // asistencia. Ausencias, licencias, feriados, vacaciones y días pagados (30 − ausencias − licencias) no cambian.
  const PF_NO_CUENTA = { asistencia: true, hora_extra: true, turno_extra: true, domingo: true };
  const noCuenta = (x, concepto) => x.pagado_fuera === true && !!PF_NO_CUENTA[concepto];
  const ETQ_MOV = { bono: 'Bono variable', anticipo: 'Anticipo / quincena', cuota_prestamo: 'Cuota de préstamo', descuento: 'Otro descuento' };

  // encabezado de la tabla del Resumen → [concepto, cifra de esa celda]. Solo se puede tocar una cifra distinta de 0
  // (019: para la gerencia, también el 0 de las columnas que se corrigen aquí, para poder agregar un día).
  const COLUMNAS = {
    'Asist.': ['asistencia', r => num(r.dias_asistencia) + num(r.dias_libres)], 'Aus.': ['ausencia', r => r.ausencias], 'Lic.': ['licencia', r => r.licencias],   // 020: + libres
    'Extra aprob.': ['extra_aprob', r => r.min_extra_aprobados], 'Extra mes ant.': ['mes_ant', r => r.min_mes_anterior],
    'Extra pend.': ['extra_pend', r => r.min_extra_pendientes], 'Horas feriado': ['feriado', r => r.min_feriado], 'Domingos': ['domingos', r => r.n_domingos],
    'Turnos': ['turnos', r => num(r.turnos_extra) + num(r.turnos_finde)], 'Pago turnos': ['turnos', r => r.pago_turnos],
    'Bonos fijos': ['bonos_fijos', r => r.bonos_fijos_mes], 'Bonos var.': ['bono', r => r.bonos_variables],
    'Consumo': ['consumo', r => r.consumo], 'Consumo sin desc.': ['consumo', r => r.consumo_no_descontado],
    'Anticipos': ['anticipo', r => r.anticipos], 'Cuotas prést.': ['cuota_prestamo', r => r.cuotas_prestamo], 'Otros desc.': ['descuento', r => r.otros_descuentos] };
  const CERO = { 'Asist.': 1, 'Aus.': 1, 'Extra aprob.': 1, 'Extra pend.': 1, 'Horas feriado': 1, 'Domingos': 1, 'Turnos': 1 };
  // 019: conceptos que se corrigen aquí → tipo de registro (y lo que se propone al agregar)
  const EDIT = { asistencia: { crit: 'asistencia' }, domingos: { crit: 'asistencia', domingo: true }, ausencia: { crit: 'ausencia' },
    extra_aprob: { crit: 'hora_extra', estado: 'aprobada' }, extra_pend: { crit: 'hora_extra', estado: 'por_aprobar' },
    feriado: { crit: 'feriado' }, turnos: { crit: 'turno_extra' } };
  const ESTADO_TXT = { aprobada: 'aprobada', por_aprobar: 'por aprobar', rechazada: 'rechazada' };
  const estadoDe = x => (x.aprobado === true ? 'aprobada' : x.aprobado === false ? 'rechazada' : 'por_aprobar');
  const CON_TIEMPO = { hora_extra: true, feriado: true };
  let reabrir = null;   // 019: { tid, clave, msg, aviso }: después de un cambio, el Resumen se recarga y vuelve a abrir este detalle

  // OJO: los títulos van en el nombre accesible de cada cifra: no usar palabras de otros botones de la pantalla («Aprobar»,
  // «Guardar», «Cierre», «Resumen», «Consumos»…), porque las pruebas (y los lectores de pantalla) los buscan por nombre.
  g.DetalleResumen = (ctx, tabla, d) => {
    const { h, fill, sb, ok, clp, dmy, fmtMin } = ctx;
    if (!tabla || !tabla.tHead || !tabla.tBodies[0]) return;
    try { activar(); } catch (e) { tabla.closest('.scroll')?.before(h('p', { class: 'msg err' }, 'No se pudo activar el detalle de las cifras: ' + (e.message || e))); }

    function activar() {
      const { res, per, ini, fin, par, vt, bfs, hant } = d;
      const ger = !!ctx.ger;
      const diasMes = num(par && par.dias_mes) || 30;
      const nDias = n => `${n} día${Number(n) === 1 ? '' : 's'}`;
      const cache = new Map();
      // ---------- datos de UNA persona (al tocar su primera cifra) ----------
      const datosDe = tid => { if (!cache.has(tid)) cache.set(tid, leer(tid).catch(e => { cache.delete(tid); throw e; })); return cache.get(tid); };
      async function leer(tid) {
        const [regs, movs, cons, sd] = await Promise.all([
          ok(sb.from('registros').select('*').eq('trabajador_id', tid).gte('fecha', per.desde).lte('fecha', per.hasta).order('fecha')),
          ok(sb.from('movimientos').select('*').eq('trabajador_id', tid).eq('mes', ini)),
          ok(sb.from('consumos').select('*').eq('trabajador_id', tid).gte('fecha', per.desde).lte('fecha', per.hasta).order('fecha')),
          ok(sb.from('consumo_sin_descuento').select('*').eq('trabajador_id', tid))]);
        const ids = regs.filter(x => x.criterio === 'turno_extra').map(x => x.id);
        const montos = ids.length ? await ok(sb.from('montos_turno').select('*').in('registro_id', ids)) : [];
        return { regs: regs.filter(x => x.fecha >= per.desde && x.fecha <= per.hasta), movs, cons, sinDesc: sd.length > 0, montos };
      }
      // ---------- piezas de cada línea ----------
      const nota = x => (x && x.nota ? h('span', { class: 'muted' }, ' · ' + x.nota) : null);
      const lDia = x => [h('span', { class: 'det-dia' }, dia(x.fecha)), nota(x)];
      const lMin = x => [h('span', { class: 'det-dia' }, dia(x.fecha)), ' · ' + fmtMin(x.minutos).trim(), nota(x)];
      // días seguidos de la misma clase (sin nota) → un tramo: «lun 01-12 al vie 05-12 · 5 días»
      const tramos = (filas, clase) => filas.reduce((out, x) => { const u = out[out.length - 1], k = clase ? clase(x) : '';
        if (u && u.k === k && !u.nota && !x.nota && diaSig(u.hasta) === x.fecha) { u.hasta = x.fecha; u.n++; } else out.push({ desde: x.fecha, hasta: x.fecha, n: 1, k, nota: x.nota || null });
        return out; }, []);
      const lTramo = (t, extra) => [h('span', { class: 'det-dia' }, t.n === 1 ? dia(t.desde) : `${dia(t.desde)} al ${dia(t.hasta)}`), t.n > 1 ? ' · ' + nDias(t.n) : null, ...[].concat(extra || []), nota(t)];   // h() aplana un solo nivel
      const de = (D, crit) => D.regs.filter(x => x.criterio === crit);
      const separa = (filas, concepto) => [filas.filter(x => !noCuenta(x, concepto)), filas.filter(x => noCuenta(x, concepto))];
      const yaPagado = (filas, linea) => ({ titulo: 'Ya pagado fuera de la plataforma: no se cuenta aquí', clase: 'fuera',
        lineas: filas.map(x => [...[].concat(linea(x)), x.pagado_fuera_nota ? h('span', { class: 'muted' }, ' · ' + x.pagado_fuera_nota) : null]) });
      const nDom = n => `${n} domingo${Number(n) === 1 ? '' : 's'}`, nTur = n => `${n} turno${Number(n) === 1 ? '' : 's'}`;

      // ---------- cada concepto: líneas que cuentan, comparación con el Resumen y lo que va aparte ----------
      const valorHabitual = f => { const v = vt.filter(y => y.vigente_desde <= f).sort((a, b) => (a.vigente_desde < b.vigente_desde ? 1 : -1))[0], fds = [0, 6].includes(dow(f));
        return v ? { monto: num(fds ? v.valor_finde : v.valor_normal), txt: (fds ? 'fin de semana' : 'día de semana') + ', valor habitual' } : { monto: null, txt: 'sin valor definido' }; };
      const valorTurno = (D, x) => {
        const m = D.montos.find(y => y.registro_id === x.id); if (m) return { monto: num(m.monto), txt: 'monto propio' };
        return valorHabitual(x.fecha);
      };
      const mov = tipo => ({ titulo: { bono: 'Bonos variables', anticipo: 'Anticipos / quincenas', cuota_prestamo: 'Cuotas de préstamo', descuento: 'Otros descuentos' }[tipo], mes: true,
        armar: (D, r) => { const f = D.movs.filter(x => x.tipo === tipo), campo = { bono: 'bonos_variables', anticipo: 'anticipos', cuota_prestamo: 'cuotas_prestamo', descuento: 'otros_descuentos' }[tipo];
          return { lineas: f.map(x => [h('strong', {}, x.concepto || ETQ_MOV[tipo]), ' · ' + clp(x.monto), nota(x), x.prestamo_id ? h('span', { class: 'muted' }, ' · asociada a su préstamo') : null]),
            comparar: [['', suma(f, 'monto'), r[campo], clp]] }; } });
      const C = {
        asistencia: { titulo: 'Días trabajados', armar: (D, r) => { const [si, no] = separa(de(D, 'asistencia'), 'asistencia'), li = de(D, 'libre');
          // lo marcado «pagado fuera» (016) no cuenta en «Asist.»: va aparte, con su nota.
          // 020: el día libre cuenta como día trabajado (solo en lo que se muestra; no cambia ningún pago): «trabajados N · libres M»
          const conLib = li.length > 0 || num(r.dias_libres) > 0, todos = [...si, ...li].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
          return { lineas: tramos(todos, x => x.criterio).map(t => lTramo(t, t.k === 'libre' ? [' ', h('span', { class: 'badge det-libre' }, 'libre')] : null)),
            comparar: conLib ? [['trabajados', si.length, r.dias_asistencia, nDias], ['libres', li.length, r.dias_libres, nDias], ['total', si.length + li.length, num(r.dias_asistencia) + num(r.dias_libres), nDias]] : [['', si.length, r.dias_asistencia, nDias]],
            aparte: [yaPagado(no, lDia)], nota: conLib ? 'El día libre cuenta como día trabajado y no cambia ningún pago (días pagados, domingos, horas ni turnos).' : null }; } },
        ausencia: { titulo: 'Ausencias', armar: (D, r) => { const [si, no] = separa(de(D, 'ausencia'), 'ausencia');
          return { lineas: tramos(si, x => (x.permiso_sg_id ? 'sg' : '')).map(t => lTramo(t, t.k === 'sg' ? [' ', h('span', { class: 'badge' }, 'permiso sin goce')] : null)),
            comparar: [['', si.length, r.ausencias, nDias]], aparte: [yaPagado(no, lDia)], nota: 'Cada ausencia (y cada día de permiso sin goce) descuenta un día pagado.' }; } },
        licencia: { titulo: 'Días de licencia', armar: (D, r) => { const [si, no] = separa(de(D, 'licencia'), 'licencia');
          return { lineas: tramos(si).map(t => lTramo(t)), comparar: [['', si.length, r.licencias, nDias]], aparte: [yaPagado(no, lDia)],
            nota: ger ? 'Las licencias se registran y se corrigen en Novedades (no aquí).' : null }; } },
        extra_aprob: { titulo: 'Horas extra aprobadas', armar: (D, r) => { const [si, no] = separa(de(D, 'hora_extra'), 'hora_extra'), ap = si.filter(x => x.aprobado === true);
          return { lineas: ap.map(lMin), comparar: [['', suma(ap, 'minutos'), r.min_extra_aprobados, fmtMin]],
            aparte: [{ titulo: 'Por aprobar: todavía no suman (se aprueban arriba, en «Horas extra por aprobar»)', clase: 'pend', lineas: si.filter(x => x.aprobado == null).map(lMin) },
              { titulo: 'Rechazadas: no se pagan', clase: 'fuera', lineas: si.filter(x => x.aprobado === false).map(lMin) }, yaPagado(no.filter(x => x.aprobado != null), lMin)] }; } },   // las por aprobar marcadas van en «Extra pend.»
        extra_pend: { titulo: 'Horas extra pendientes', armar: (D, r) => { const [si, no] = separa(de(D, 'hora_extra'), 'hora_extra'), pe = si.filter(x => x.aprobado == null);
          return { lineas: pe.map(lMin), comparar: [['', suma(pe, 'minutos'), r.min_extra_pendientes, fmtMin]], aparte: [yaPagado(no.filter(x => x.aprobado == null), lMin)],
            nota: 'Se aprueban o rechazan arriba, en «Horas extra por aprobar». Solo las aprobadas se pagan.' }; } },
        mes_ant: { titulo: 'Horas del mes anterior', mes: true, armar: (D, r) => { const f = hant.filter(x => x.trabajador_id === r.trabajador_id);
          return { lineas: f.map(x => [fmtMin(x.minutos).trim(), x.nota ? h('span', { class: 'muted' }, ' · ' + x.nota) : h('span', { class: 'muted' }, ' · sin nota')]),
            comparar: [['', suma(f, 'minutos'), r.min_mes_anterior, fmtMin]], nota: 'No alcanzaron a entrar en el corte anterior: se cargan como un total, sin fechas, y se pagan como hora extra en este mes.' }; } },
        feriado: { titulo: 'Horas trabajadas en feriado', armar: (D, r) => { const [si, no] = separa(de(D, 'feriado'), 'feriado');
          // 022 (Pablo, 27-dic): la hora extra se paga como extra, no como feriado → feriado mostrado = anotado − hora extra (aprobada o por
          // aprobar; la rechazada no) de ese mismo día, sin bajar de 0. Lo anotado en el registro no cambia (se corrige con «Corregir»).
          const exDia = f => de(D, 'hora_extra').filter(e => e.fecha === f && e.aprobado !== false).reduce((n, e) => n + num(e.minutos), 0);
          const neto = x => Math.max(0, num(x.minutos) - exDia(x.fecha));
          const lNeto = x => [h('span', { class: 'det-dia' }, dia(x.fecha)), ' · ' + fmtMin(neto(x)).trim(),
            exDia(x.fecha) > 0 ? h('span', { class: 'muted' }, ` (anotado ${fmtMin(x.minutos).trim()} − ${fmtMin(Math.min(num(x.minutos), exDia(x.fecha))).trim()} de hora extra, que se paga como extra)`) : null, nota(x)];
          return { lineas: si.filter(x => neto(x) > 0).map(lNeto), comparar: [['', suma(si, neto), r.min_feriado, fmtMin]], aparte: [yaPagado(no, lMin)],
            nota: 'No incluye la hora extra de ese día (se paga como extra, no se cuenta dos veces). Van al contador; la app no calcula su pago.' }; } },
        domingos: { titulo: 'Domingos trabajados', armar: (D, r) => { const [si, no] = separa(de(D, 'asistencia').filter(x => dow(x.fecha) === 0), 'domingo');
          return { lineas: si.map(lDia), comparar: [['', si.length, r.n_domingos, nDom]], aparte: [yaPagado(no, lDia)],
            nota: r.tipo_jornada === 'part_time' && num(r.pago_domingos) === 0 ? 'Part time: no lleva recargo de domingo.' : 'Cada «Asistió» en domingo paga el recargo, sin aprobación.' }; } },
        turnos: { titulo: 'Turnos extra', armar: (D, r) => { const [si, no] = separa(de(D, 'turno_extra'), 'turno_extra');
          const linea = x => { const v = valorTurno(D, x); return [h('span', { class: 'det-dia' }, dia(x.fecha)), ' · ', v.monto == null ? h('span', { class: 'badge warn' }, v.txt) : `${clp(v.monto)} (${v.txt})`, nota(x)]; };
          return { lineas: si.map(linea), comparar: [['', si.length, num(r.turnos_extra) + num(r.turnos_finde), nTur], ['pago', suma(si, x => valorTurno(D, x).monto), r.pago_turnos, clp]], aparte: [yaPagado(no, linea)] }; } },
        bonos_fijos: { titulo: 'Bonos fijos', mes: true, armar: (D, r) => { const dias = num(r.dias_pagados);
          const f = bfs.filter(b => b.trabajador_id === r.trabajador_id && b.vigente_desde <= fin && (!b.vigente_hasta || b.vigente_hasta >= ini));
          const monto = b => (b.prorratea ? Math.round(num(b.monto) * dias / diasMes) : num(b.monto));
          return { lineas: f.map(b => [h('strong', {}, b.nombre), ` · ${clp(b.monto)} al mes · `, b.prorratea ? `${dias} de ${diasMes} días pagados: ${clp(monto(b))}` : `sin prorrateo: ${clp(monto(b))}`,
            h('span', { class: 'muted' }, ` · desde ${dmy(b.vigente_desde)}${b.vigente_hasta ? ' hasta ' + dmy(b.vigente_hasta) : ''}`)]),
            comparar: [['', suma(f, monto), r.bonos_fijos_mes, clp]] }; } },
        bono: mov('bono'), anticipo: mov('anticipo'), cuota_prestamo: mov('cuota_prestamo'), descuento: mov('descuento'),
        consumo: { titulo: 'Consumo del personal', armar: (D, r) => { const f = D.cons.filter(x => !x.anulado), an = D.cons.filter(x => x.anulado);
          const carta = suma(f, 'monto'), dcto = Math.round(f.reduce((s, x) => s + num(x.monto) * (100 - num(x.descuento_pct)), 0) / 100);
          const linea = x => [h('span', { class: 'det-dia' }, dia(x.fecha)), ` · ${x.descripcion || 'sin descripción'} · ${clp(x.monto)}`];
          return { lineas: f.map(linea), aparte: [{ titulo: 'Anulados: no cuentan', clase: 'fuera', lineas: an.map(linea) }],
            comparar: D.sinDesc ? [['se descuenta', 0, r.consumo, clp], ['sin descuento', carta, r.consumo_no_descontado, clp]] : [['se descuenta', dcto, r.consumo, clp], ['sin descuento', 0, r.consumo_no_descontado, clp]],
            nota: D.sinDesc ? `Precio de carta ${clp(carta)}: se anota y NO se descuenta (persona marcada sin descuento).` : `Precio de carta ${clp(carta)}; se descuenta ${clp(dcto)} (con el descuento del personal, redondeado una vez sobre la suma).` }; } },
      };

      // ---------- abrir y cerrar ----------
      const caja = tabla.closest('.scroll');
      let abierto = null, n = 0;
      function cerrar(foco) {
        if (!abierto) return; const a = abierto; abierto = null;
        a.tr.remove(); a.btn.setAttribute('aria-expanded', 'false'); a.btn.classList.remove('det-activo'); if (foco) a.btn.focus();
      }
      function contenido(spec, r, D) {
        const a = spec.armar(D, r), cmp = a.comparar, calza = cmp.every(c => num(c[1]) === num(c[2]));
        const txt = i => cmp.map(c => (c[0] ? c[0] + ' ' : '') + String(c[3](num(c[i]))).trim()).join(' · ');
        return [h('div', { class: 'det-cab' }, h('strong', {}, `${r.nombre} · ${spec.titulo}`), h('button', { type: 'button', class: 'btn sm sec det-cerrar', onclick: () => cerrar(true) }, 'Cerrar')),
          h('p', { class: 'muted det-periodo' }, spec.mes ? `Mes de pago ${ini.slice(5, 7)}-${ini.slice(0, 4)} (va por mes, no por el corte del 25)` : `Periodo del ${dmy(per.desde)} al ${dmy(per.hasta)}`),
          a.lineas.length ? h('ul', { class: 'det-lista' }, a.lineas.map(x => h('li', {}, x))) : h('p', { class: 'muted' }, 'No hay nada que cuente.'),
          calza ? h('p', { class: 'det-total' }, `Suma del detalle: ${txt(1)}. Calza con el Resumen.`)
            : h('p', { class: 'msg err det-no-calza', role: 'alert' }, h('strong', {}, 'Ojo: el detalle no calza con el total. '), `Detalle: ${txt(1)}; Resumen: ${txt(2)}. Si alguien anotó algo recién, vuelve a abrir el Resumen; si sigue igual, avísale a Pablo antes de usar esta cifra.`),
          (a.aparte || []).filter(x => x.lineas.length).map(x => h('div', { class: 'det-aparte ' + x.clase }, h('strong', {}, x.titulo), h('ul', { class: 'det-lista' }, x.lineas.map(l => h('li', {}, l))))),
          a.nota ? h('p', { class: 'muted' }, a.nota) : null];
      }
      async function abrir(btn, fila, r, clave, opts) {
        const mismo = abierto && abierto.btn === btn; cerrar(false); if (mismo) return;
        const id = 'det-' + (++n);
        const panel = h('div', { class: 'det-panel', id, role: 'region', 'aria-label': `Detalle de ${C[clave].titulo.toLowerCase()} de ${r.nombre}` }, h('p', { class: 'muted' }, 'Cargando el detalle…'));
        panel.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.target.closest('.det-ed')) cerrar(true); });
        const tr = h('tr', { class: 'det-fila' }, h('td', { colspan: fila.cells.length }, panel));
        fila.after(tr); btn.setAttribute('aria-expanded', 'true'); btn.setAttribute('aria-controls', id); btn.classList.add('det-activo');
        abierto = { btn, tr };
        panel.style.width = Math.max(240, Math.min(720, (caja ? caja.clientWidth : 360), tabla.offsetWidth) - 4) + 'px';   // que quepa en lo visible de la caja
        try {
          const D = await datosDe(r.trabajador_id); if (!abierto || abierto.tr !== tr) return;
          fill(panel, contenido(C[clave], r, D), ger && EDIT[clave] ? seccionEditar(clave, r, D, opts || {}) : null);
        } catch (e) { if (abierto && abierto.tr === tr) fill(panel, h('p', { class: 'msg err' }, 'No se pudo leer el detalle: ' + (e.message || e)), h('button', { type: 'button', class: 'btn sm sec det-cerrar', onclick: () => cerrar(true) }, 'Cerrar')); }
        if (abierto && abierto.tr === tr && panel.scrollIntoView) panel.scrollIntoView({ block: 'nearest' });
      }

      // ---------- 019: corregir, eliminar y agregar días (solo gerencia) ----------
      let cierres = null;
      const leerCierres = () => cierres || (cierres = ok(sb.from('cierres').select('mes,version,desde,hasta').eq('empresa_id', d.empresa)).catch(() => []));
      const mmaa = f => `${String(f).slice(5, 7)}-${String(f).slice(0, 4)}`;
      const cierreEn = (cs, f) => { const c = cs.filter(x => x.desde <= f && f <= x.hasta); if (!c.length) return null;
        const mes = c.map(x => x.mes).sort().pop(); return { mes, version: Math.max(...c.filter(x => x.mes === mes).map(x => x.version)) }; };
      const avisoCierre = c => (c ? ` El mes de pago ${mmaa(c.mes)} ya tiene cierre (versión ${c.version}): después hay que volver a cerrarlo en la pestaña Cierre.` : '');
      const tiempo = m => fmtMin(m).trim();
      // «2 h extra (aprobada)», «8 h de feriado», «el turno extra (monto propio $17.000)», «la asistencia del domingo (con su recargo)»…
      function queEs(x, D) {
        if (x.criterio === 'hora_extra') return `${tiempo(x.minutos)} extra (${ESTADO_TXT[estadoDe(x)]})`;
        if (x.criterio === 'feriado') return `${tiempo(x.minutos)} de feriado`;
        if (x.criterio === 'turno_extra') { const m = D && D.montos.find(y => y.registro_id === x.id); return 'el turno extra' + (m ? ` (monto propio ${clp(m.monto)})` : ''); }
        if (x.criterio === 'asistencia') return dow(x.fecha) === 0 ? 'la asistencia del domingo (con su recargo)' : 'la asistencia';
        return 'la ausencia';
      }
      const ART = { asistencia: 'asistencia', ausencia: 'ausencia', hora_extra: 'hora extra', turno_extra: 'turno extra', feriado: 'feriado' };
      function seccionEditar(clave, r, D, opts) {
        const E = EDIT[clave], ed = h('div', { class: 'det-editor' });
        const regs = D.regs.filter(x => x.criterio === E.crit && (!E.domingo || dow(x.fecha) === 0)).sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
        const boton = h('button', { type: 'button', class: 'btn sm sec det-corregir', 'aria-expanded': 'false' }, 'Corregir o agregar días');
        let zonaAbierta = null;
        const abrirZona = (zona, ...cosas) => { if (zonaAbierta && zonaAbierta !== zona) fill(zonaAbierta); zonaAbierta = zona; fill(zona, ...cosas); };
        // después de un cambio: el Resumen se recarga y este detalle se vuelve a abrir con el resultado
        async function terminar(texto, c, zona) {
          const msg = texto + (c && c.cierre_version ? ` El mes de pago ${mmaa(c.cierre_mes)} ya estaba cerrado (versión ${c.cierre_version}): hay que volver a cerrarlo en la pestaña Cierre.` : '');
          if (ctx.aviso) ctx.aviso(msg, false);
          if (!ctx.recargar) return fill(zona, h('p', { class: 'msg ok', role: 'status' }, msg + ' Vuelve a abrir el Resumen para ver las cifras al día.'));
          reabrir = { tid: r.trabajador_id, clave, msg, aviso: !!(c && c.cierre_version) };
          try { await ctx.recargar(); } catch (e) { reabrir = null; fill(zona, h('p', { class: 'msg err', role: 'alert' }, msg + ' Pero no se pudo recargar el Resumen: ' + (e.message || e) + '. Vuelve a abrirlo.')); }
        }
        const fallo = (zona, e) => { const p = zona.querySelector('.det-error') || h('p', { class: 'msg err det-error', role: 'alert' }); p.textContent = ctx.msgErr ? ctx.msgErr(e) : 'No se pudo completar: ' + (e.message || e); zona.append(p); };
        // confirmación obligatoria: nada se envía a la base sin «Sí, …»
        const confirmar = (zona, texto, si, accion) => {
          const caja2 = h('div', { class: 'msg aviso det-confirmar', role: 'alert' }, texto,
            h('div', { class: 'row', style: 'margin-top:8px' },
              h('button', { type: 'button', class: 'btn sm', onclick: async e => { const b = e.currentTarget; b.disabled = true; try { await accion(); } catch (er) { b.disabled = false; fallo(zona, er); } } }, si),
              h('button', { type: 'button', class: 'btn sm sec', onclick: () => fill(zona) }, 'No, volver')));
          return caja2;
        };
        const unaFila = (data, comprobar) => { const x = Array.isArray(data) ? data[0] : data; if (!x || !comprobar(x)) throw new Error('la base no devolvió el registro: no quedó guardado. Vuelve a abrir el Resumen y revisa.'); return x; };
        const campoTiempo = m => { const hh = h('input', { type: 'number', min: 0, max: 16, value: Math.floor(num(m) / 60), 'aria-label': 'Horas', inputmode: 'numeric' });
          const mm = h('input', { type: 'number', min: 0, max: 59, step: 5, value: num(m) % 60, 'aria-label': 'Minutos', inputmode: 'numeric' });
          return { el: h('div', { class: 'inline' }, hh, 'h', mm, 'min'), val: () => Number(hh.value || 0) * 60 + Number(mm.value || 0) }; };
        const campoEstado = v => h('select', { 'aria-label': 'Estado de la hora extra' }, ...Object.keys(ESTADO_TXT).map(k => h('option', { value: k, selected: k === v ? 'selected' : null }, ESTADO_TXT[k])));
        const campoMonto = (f, m) => { const hab = valorHabitual(f).monto;
          return h('input', { type: 'number', inputmode: 'numeric', min: 0, step: 1, value: m == null ? '' : m, placeholder: hab == null ? 'Sin valor habitual' : 'Habitual ' + clp(hab), 'aria-label': 'Monto propio del turno (vacío = habitual)' }); };
        const campoNota = v => h('input', { type: 'text', maxlength: 300, value: v || '', 'aria-label': 'Nota' });
        const etq = (t, el) => h('div', { class: 'field' }, h('label', {}, t), el);

        function editar(x, zona) {
          const cT = CON_TIEMPO[x.criterio] ? campoTiempo(x.minutos) : null, cE = x.criterio === 'hora_extra' ? campoEstado(estadoDe(x)) : null;
          const mAnt = x.criterio === 'turno_extra' ? (D.montos.find(y => y.registro_id === x.id) || {}).monto ?? null : null;
          const cM = x.criterio === 'turno_extra' ? campoMonto(x.fecha, mAnt) : null, cN = campoNota(x.nota);
          const conf = h('div');
          const revisar = async () => {
            fill(conf); zona.querySelector('.det-error')?.remove();
            const min = cT ? cT.val() : null, est = cE ? cE.value : null, nt = cN.value.trim(), mv = cM ? cM.value.trim() : '';
            const monto = cM ? (mv === '' ? null : Number(mv)) : null;
            if (cT && (!(min > 0) || min > 960)) return fallo(zona, new Error('el tiempo tiene que ser mayor que 0 y de hasta 16 horas.'));
            if (cM && monto != null && (!Number.isInteger(monto) || monto < 0)) return fallo(zona, new Error('el monto del turno es un número entero desde 0 (vacío = valor habitual).'));
            const cambios = [];
            if (cT && min !== num(x.minutos)) cambios.push(`${tiempo(x.minutos)} → ${tiempo(min)}`);
            if (cE && est !== estadoDe(x)) cambios.push(`${ESTADO_TXT[estadoDe(x)]} → ${ESTADO_TXT[est]}`);
            if (cM && monto !== mAnt) cambios.push(`monto ${mAnt == null ? 'habitual' : clp(mAnt)} → ${monto == null ? 'habitual' : clp(monto)}`);
            if (nt !== (x.nota || '').trim()) cambios.push(`nota «${nt || 'sin nota'}»`);
            if (!cambios.length) return fallo(zona, new Error('no cambiaste nada.'));
            const c = cierreEn(await leerCierres(), x.fecha);
            fill(conf, confirmar(zona, `Vas a cambiar ${queEs(x, D)} del ${dia(x.fecha)} de ${r.nombre}: ${cambios.join(', ')}. ¿Confirmas?` + avisoCierre(c), 'Sí, guardar el cambio', async () => {
              const y = unaFila(await ok(sb.rpc('editar_registro', { p_id: x.id, p_nota: nt || null, p_minutos: cT ? min : null, p_estado: est, p_monto_turno: monto })), z => z.id === x.id);
              await terminar(`Corregido: ${ART[x.criterio]} del ${dia(x.fecha)} de ${r.nombre} (${cambios.join(', ')}). Queda en el historial.`, y, zona);
            }));
          };
          abrirZona(zona, h('div', { class: 'sub det-form' }, cT && etq('Tiempo', cT.el), cE && etq('Estado', cE), cM && etq('Monto propio del turno', cM), etq('Nota', cN),
            h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm', onclick: () => revisar() }, 'Revisar cambio'), h('button', { type: 'button', class: 'btn sm sec', onclick: () => fill(zona) }, 'Cancelar')), conf));
        }
        async function eliminar(x, zona) {
          const c = cierreEn(await leerCierres(), x.fecha);
          abrirZona(zona, confirmar(zona, `Vas a ELIMINAR ${queEs(x, D)} del ${dia(x.fecha)} de ${r.nombre}` + (x.nota ? ` («${x.nota}»)` : '') + '. Queda en el historial. ¿Confirmas?' + avisoCierre(c), 'Sí, eliminar el día', async () => {
            const y = unaFila(await ok(sb.rpc('eliminar_registro', { p_id: x.id })), z => z.id === x.id);
            await terminar(`Eliminado: ${queEs(x, D)} del ${dia(x.fecha)} de ${r.nombre}. Queda en el historial.`, y, zona);
          }));
        }
        function agregar(zona) {
          const f = h('input', { type: 'date', max: hoyCl(), 'aria-label': 'Fecha del día que se agrega' });
          const cT = CON_TIEMPO[E.crit] ? campoTiempo(0) : null, cE = E.crit === 'hora_extra' ? campoEstado(E.estado || 'aprobada') : null;
          const cM = E.crit === 'turno_extra' ? h('input', { type: 'number', inputmode: 'numeric', min: 0, step: 1, placeholder: 'vacío = valor habitual', 'aria-label': 'Monto propio del turno (vacío = habitual)' }) : null;
          const cN = campoNota(''), conf = h('div');
          const revisar = async () => {
            fill(conf); zona.querySelector('.det-error')?.remove();
            const fe = f.value, min = cT ? cT.val() : 0, est = cE ? cE.value : null, nt = cN.value.trim(), mv = cM ? cM.value.trim() : '';
            const monto = cM && mv !== '' ? Number(mv) : null;
            if (!fe) return fallo(zona, new Error('elige la fecha.'));
            if (fe > hoyCl()) return fallo(zona, new Error('la fecha no puede ser posterior a hoy.'));
            if (E.domingo && dow(fe) !== 0) return fallo(zona, new Error(`en «Domingos» la fecha tiene que ser un domingo (el ${dmy(fe)} es ${SEM[dow(fe)]}); para otro día, agrégalo en «Asist.».`));
            if (cT && (!(min > 0) || min > 960)) return fallo(zona, new Error('el tiempo tiene que ser mayor que 0 y de hasta 16 horas.'));
            if (cM && monto != null && (!Number.isInteger(monto) || monto < 0)) return fallo(zona, new Error('el monto del turno es un número entero desde 0 (vacío = valor habitual).'));
            // ya existe ese día: avisar y ofrecer corregirlo (si está en este periodo)
            const mismos = await ok(sb.from('registros').select('*').eq('trabajador_id', r.trabajador_id).eq('fecha', fe));
            const igual = mismos.find(x => x.criterio === E.crit);
            if (igual) {
              const enLista = regs.find(x => x.id === igual.id), z2 = enLista && document.querySelector(`[data-reg="${igual.id}"] .det-accion`);
              fallo(zona, new Error(`ya hay ${ART[E.crit]} el ${dia(fe)}: corrígelo en la lista en vez de agregarlo otra vez.`));
              if (enLista && z2 && !(igual.pagado_fuera === true)) zona.querySelector('.det-error').append(' ', h('button', { type: 'button', class: 'btn sm sec', onclick: () => editar(enLista, z2) }, 'Corregir ese día'));
              return;
            }
            const otro = ['asistencia', 'ausencia'].includes(E.crit) && mismos.find(x => ['asistencia', 'ausencia', 'licencia', 'vacaciones', 'libre'].includes(x.criterio));
            if (otro) return fallo(zona, new Error(otro.criterio === 'libre' ? 'ese día está marcado «Libre»: quítalo primero en Hoy si corresponde.' : `ese día ya tiene «${otro.criterio}»: elimínalo primero si corresponde.`));
            const c = cierreEn(await leerCierres(), fe);
            const desc = E.crit === 'hora_extra' ? `${tiempo(min)} extra (${ESTADO_TXT[est]})` : E.crit === 'feriado' ? `${tiempo(min)} de feriado`
              : E.crit === 'turno_extra' ? 'un turno extra ' + (monto == null ? 'al valor habitual' : `con monto propio ${clp(monto)}`)
              : E.crit === 'asistencia' ? (dow(fe) === 0 ? 'asistencia en domingo (paga el recargo)' : 'asistencia') : 'una ausencia';
            const fuera = fe < per.desde || fe > per.hasta ? ` Ojo: el ${dmy(fe)} está fuera del periodo de este Resumen (${dmy(per.desde)} al ${dmy(per.hasta)}): se va a sumar en otro mes de pago.` : '';
            fill(conf, confirmar(zona, `Vas a AGREGAR ${desc} el ${dia(fe)} a ${r.nombre}` + (nt ? ` (nota «${nt}»)` : '') + '. ¿Confirmas?' + fuera + avisoCierre(c), 'Sí, agregar el día', async () => {
              const y = unaFila(await ok(sb.rpc('agregar_registro', { p_trabajador: r.trabajador_id, p_fecha: fe, p_criterio: E.crit, p_minutos: min, p_nota: nt || null, p_estado: est, p_monto_turno: monto })),
                z => !!z.id && z.fecha === fe && z.criterio === E.crit);
              await terminar(`Agregado: ${desc} el ${dia(fe)} a ${r.nombre}. Queda en el historial.` + fuera, y, zona);
            }));
          };
          abrirZona(zona, h('div', { class: 'sub det-form det-agregar' }, etq('Fecha', f), cT && etq('Tiempo', cT.el), cE && etq('Estado', cE), cM && etq('Monto propio del turno', cM), etq('Nota', cN),
            h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm', onclick: () => revisar() }, 'Revisar día nuevo'), h('button', { type: 'button', class: 'btn sm sec', onclick: () => fill(zona) }, 'Cancelar')), conf));
        }
        function filaReg(x) {
          const zona = h('div', { class: 'det-accion' });
          const valor = x.criterio === 'hora_extra' ? [' · ' + tiempo(x.minutos) + ' ', h('span', { class: 'badge ' + (x.aprobado === true ? 'ok' : x.aprobado === false ? 'bad' : 'warn') }, ESTADO_TXT[estadoDe(x)])]
            : x.criterio === 'feriado' ? [' · ' + tiempo(x.minutos)]
            : x.criterio === 'turno_extra' ? (v => [' · ' + (v.monto == null ? v.txt : `${clp(v.monto)} (${v.txt})`)])(valorTurno(D, x)) : [];
          const bloqueado = x.pagado_fuera === true ? h('span', { class: 'badge' }, 'pagado fuera: no se cambia aquí')
            : x.licencia_id || x.permiso_sg_id ? h('span', { class: 'badge' }, (x.permiso_sg_id ? 'permiso sin goce' : 'licencia') + ': se cambia en Novedades') : null;
          return h('li', { class: 'det-reg', 'data-reg': x.id, 'data-fecha': x.fecha },
            h('div', { class: 'det-reg-linea' }, h('span', { class: 'grow' }, h('span', { class: 'det-dia' }, dia(x.fecha)), ...valor, nota(x), x.pagado_fuera_nota && x.pagado_fuera === true ? h('span', { class: 'muted' }, ' · ' + x.pagado_fuera_nota) : null),
              bloqueado || h('span', { class: 'det-botones' },
                h('button', { type: 'button', class: 'btn sm sec', 'aria-label': `Editar el ${dia(x.fecha)}`, onclick: () => editar(x, zona) }, 'Editar'),
                h('button', { type: 'button', class: 'btn sm sec', 'aria-label': `Eliminar el ${dia(x.fecha)}`, onclick: () => eliminar(x, zona) }, 'Eliminar'))),
            zona);
        }
        async function pintar() {
          const zonaNueva = h('div', { class: 'det-accion' });
          fill(ed, h('p', { class: 'muted' }, 'Cargando…'));
          const elim = await ok(sb.from('registros_historial').select('*').eq('trabajador_id', r.trabajador_id).eq('accion', 'eliminado').eq('criterio', E.crit)
            .gte('fecha', per.desde).lte('fecha', per.hasta).order('cambiado_en')).catch(() => []);
          const elimV = elim.filter(y => !E.domingo || dow(y.fecha) === 0);
          fill(ed, h('p', { class: 'muted' }, `Cada cambio se confirma antes y queda guardado en el historial. ${E.domingo ? 'Aquí van solo los domingos con asistencia.' : ''}`),
            regs.length ? h('ul', { class: 'det-lista det-regs' }, regs.map(filaReg)) : h('p', { class: 'muted' }, 'No hay días de este tipo en el periodo.'),
            h('div', { class: 'row', style: 'margin-top:6px' }, h('button', { type: 'button', class: 'btn sm det-agregar-dia', onclick: () => agregar(zonaNueva) }, 'Agregar día')), zonaNueva,
            elimV.length > 0 && h('details', { class: 'det-eliminados' }, h('summary', {}, `Eliminados en este periodo (${elimV.length})`),
              h('ul', { class: 'det-lista' }, elimV.map(y => h('li', { class: 'muted' }, `${dia(String(y.fecha).slice(0, 10))}` + (CON_TIEMPO[y.criterio] ? ' · ' + tiempo(y.minutos_antes) : '')
                + (y.nota_antes ? ' · ' + y.nota_antes : '') + ` · eliminado el ${dmy(new Date(y.cambiado_en).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }))}`)))));
        }
        const mostrar = v => { boton.setAttribute('aria-expanded', String(v)); boton.textContent = v ? 'Ocultar corrección' : 'Corregir o agregar días'; ed.hidden = !v; if (v) pintar().catch(e => fill(ed, h('p', { class: 'msg err' }, 'No se pudo preparar la corrección: ' + (e.message || e)))); else fill(ed); };
        boton.addEventListener('click', () => mostrar(boton.getAttribute('aria-expanded') !== 'true'));
        const sec = h('div', { class: 'det-ed' }, opts.msg && h('p', { class: 'msg ' + (opts.aviso ? 'aviso' : 'ok') + ' det-resultado', role: 'status' }, opts.msg), boton, ed);
        mostrar(!!opts.msg || regs.length === 0);
        return sec;
      }

      // ---------- cifras que se pueden tocar ----------
      const ths = [...tabla.tHead.rows[0].cells].map(c => c.textContent.trim());
      const filas = [...tabla.tBodies[0].rows];
      const botones = new Map();   // «persona|concepto» → la primera cifra de ese concepto (para volver a abrir después de un cambio)
      filas.forEach((fila, j) => {
        const r = res[j]; if (!r || fila.cells[0].textContent !== r.nombre) return;
        ths.forEach((t, i) => {
          const col = COLUMNAS[t], td = fila.cells[i]; if (!col || !td) return;
          const cero = !(num(col[1](r)) > 0); if (cero && !(ger && CERO[t])) return;
          const clave = col[0], cifra = td.textContent;
          const btn = h('button', { type: 'button', class: 'det-link' + (cero ? ' det-cero' : ''), 'aria-expanded': 'false', title: cero ? 'Ver o agregar días' : 'Ver el detalle', 'aria-label': `${cifra}: ver detalle de ${C[clave].titulo.toLowerCase()} de ${r.nombre}` }, ...td.childNodes);
          btn.addEventListener('click', () => abrir(btn, fila, r, clave));
          btn.addEventListener('keydown', e => { if (e.key === 'Escape' && abierto && abierto.btn === btn) cerrar(true); });
          td.classList.add('det-td'); td.replaceChildren(btn);
          if (!botones.has(r.trabajador_id + '|' + clave)) botones.set(r.trabajador_id + '|' + clave, { btn, fila, r });
        });
      });
      if (caja && filas.length) caja.before(h('p', { class: 'muted', id: 'det-ayuda' }, ger ? 'Toca una cifra subrayada para ver a qué días o movimientos corresponde; en asistencia, ausencias, horas extra, feriado, domingos y turnos también puedes corregir, eliminar o agregar días.'
        : 'Toca una cifra subrayada para ver a qué días o movimientos corresponde.'));
      // 019: después de un cambio, volver a abrir el mismo detalle (con el resultado y la corrección a la vista)
      if (reabrir) {
        const ra = reabrir; reabrir = null; const b = botones.get(ra.tid + '|' + ra.clave);
        if (b) abrir(b.btn, b.fila, b.r, ra.clave, { msg: ra.msg, aviso: ra.aviso });
        else if (caja) caja.before(h('p', { class: 'msg ' + (ra.aviso ? 'aviso' : 'ok') + ' det-resultado', role: 'status' }, ra.msg));
      }
    }
  };
})(window);
