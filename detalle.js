/* Resumen (solo gerencia): detalle de cada cifra (Pablo, 26-dic). Las cifras subrayadas (asistencia, ausencias, licencias,
   horas extra, horas del mes anterior, feriado, domingos, turnos, bonos, consumo, anticipos, cuotas, otros descuentos) se tocan
   y se abre, debajo de la fila, a qué días o movimientos corresponden. Otro toque (o «Cerrar», o Esc) lo cierra.
   - Lee las tablas de ESA persona recién al tocarla (pocas filas: no choca con el tope de 1000 filas de la API) y las guarda
     mientras el Resumen siga abierto. Mismo periodo de corte que el Resumen (periodo_pago, día 25) y mismas reglas que
     resumen_mensual: si la suma del detalle no calza con la cifra del Resumen, lo dice en rojo (nunca se esconde).
   - 016 (pagado_fuera): lo ya pagado fuera de la plataforma no se cuenta y se muestra aparte. La consulta pide «*»: funciona
     con o sin esa columna (sin ella las filas no traen el campo y nada queda fuera).
   app.js solo lo llama al pintar el Resumen y le pasa sus utilidades en ctx. */
(g => {
  const SEM = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const dow = f => new Date(f + 'T12:00:00Z').getUTCDay();
  const dia = f => `${SEM[dow(f)]} ${f.slice(8, 10)}-${f.slice(5, 7)}`;
  const diaSig = f => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
  const num = v => Number(v || 0);
  const suma = (filas, f) => filas.reduce((s, x) => s + num(typeof f === 'function' ? f(x) : x[f]), 0);
  // 016 (supabase/016_pagado_fuera.sql): con pagado_fuera = true, resumen_mensual deja de contar las horas extra (aprobadas y
  // por aprobar), los turnos extra, el recargo de domingo y (Pablo, 26-dic: «esos días ya fueron pagados») los días con
  // asistencia. Ausencias, licencias, feriados, vacaciones y días pagados (30 − ausencias − licencias) no cambian.
  const PF_NO_CUENTA = { asistencia: true, hora_extra: true, turno_extra: true, domingo: true };
  const noCuenta = (x, concepto) => x.pagado_fuera === true && !!PF_NO_CUENTA[concepto];
  const ETQ_MOV = { bono: 'Bono variable', anticipo: 'Anticipo / quincena', cuota_prestamo: 'Cuota de préstamo', descuento: 'Otro descuento' };

  // encabezado de la tabla del Resumen → [concepto, cifra de esa celda]. Solo se puede tocar una cifra distinta de 0.
  const COLUMNAS = {
    'Asist.': ['asistencia', r => r.dias_asistencia], 'Aus.': ['ausencia', r => r.ausencias], 'Lic.': ['licencia', r => r.licencias],
    'Extra aprob.': ['extra_aprob', r => r.min_extra_aprobados], 'Extra mes ant.': ['mes_ant', r => r.min_mes_anterior],
    'Extra pend.': ['extra_pend', r => r.min_extra_pendientes], 'Horas feriado': ['feriado', r => r.min_feriado], 'Domingos': ['domingos', r => r.n_domingos],
    'Turnos': ['turnos', r => num(r.turnos_extra) + num(r.turnos_finde)], 'Pago turnos': ['turnos', r => r.pago_turnos],
    'Bonos fijos': ['bonos_fijos', r => r.bonos_fijos_mes], 'Bonos var.': ['bono', r => r.bonos_variables],
    'Consumo': ['consumo', r => r.consumo], 'Consumo sin desc.': ['consumo', r => r.consumo_no_descontado],
    'Anticipos': ['anticipo', r => r.anticipos], 'Cuotas prést.': ['cuota_prestamo', r => r.cuotas_prestamo], 'Otros desc.': ['descuento', r => r.otros_descuentos] };

  // OJO: los títulos van en el nombre accesible de cada cifra: no usar palabras de otros botones de la pantalla («Aprobar»,
  // «Guardar», «Cierre», «Resumen», «Consumos»…), porque las pruebas (y los lectores de pantalla) los buscan por nombre.
  g.DetalleResumen = (ctx, tabla, d) => {
    const { h, fill, sb, ok, clp, dmy, fmtMin } = ctx;
    if (!tabla || !tabla.tHead || !tabla.tBodies[0]) return;
    try { activar(); } catch (e) { tabla.closest('.scroll')?.before(h('p', { class: 'msg err' }, 'No se pudo activar el detalle de las cifras: ' + (e.message || e))); }

    function activar() {
      const { res, per, ini, fin, par, vt, bfs, hant } = d;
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
      const valorTurno = (D, x) => {
        const m = D.montos.find(y => y.registro_id === x.id); if (m) return { monto: num(m.monto), txt: 'monto propio' };
        const v = vt.filter(y => y.vigente_desde <= x.fecha).sort((a, b) => (a.vigente_desde < b.vigente_desde ? 1 : -1))[0], fds = [0, 6].includes(dow(x.fecha));
        return v ? { monto: num(fds ? v.valor_finde : v.valor_normal), txt: (fds ? 'fin de semana' : 'día de semana') + ', valor habitual' } : { monto: null, txt: 'sin valor definido' };
      };
      const mov = tipo => ({ titulo: { bono: 'Bonos variables', anticipo: 'Anticipos / quincenas', cuota_prestamo: 'Cuotas de préstamo', descuento: 'Otros descuentos' }[tipo], mes: true,
        armar: (D, r) => { const f = D.movs.filter(x => x.tipo === tipo), campo = { bono: 'bonos_variables', anticipo: 'anticipos', cuota_prestamo: 'cuotas_prestamo', descuento: 'otros_descuentos' }[tipo];
          return { lineas: f.map(x => [h('strong', {}, x.concepto || ETQ_MOV[tipo]), ' · ' + clp(x.monto), nota(x), x.prestamo_id ? h('span', { class: 'muted' }, ' · asociada a su préstamo') : null]),
            comparar: [['', suma(f, 'monto'), r[campo], clp]] }; } });
      const C = {
        asistencia: { titulo: 'Días con asistencia', armar: (D, r) => { const [si, no] = separa(de(D, 'asistencia'), 'asistencia');
          // lo marcado «pagado fuera» (016) no cuenta en «Asist.»: va aparte, con su nota
          return { lineas: tramos(si).map(t => lTramo(t)), comparar: [['', si.length, r.dias_asistencia, nDias]], aparte: [yaPagado(no, lDia)] }; } },
        ausencia: { titulo: 'Ausencias', armar: (D, r) => { const [si, no] = separa(de(D, 'ausencia'), 'ausencia');
          return { lineas: tramos(si, x => (x.permiso_sg_id ? 'sg' : '')).map(t => lTramo(t, t.k === 'sg' ? [' ', h('span', { class: 'badge' }, 'permiso sin goce')] : null)),
            comparar: [['', si.length, r.ausencias, nDias]], aparte: [yaPagado(no, lDia)], nota: 'Cada ausencia (y cada día de permiso sin goce) descuenta un día pagado.' }; } },
        licencia: { titulo: 'Días de licencia', armar: (D, r) => { const [si, no] = separa(de(D, 'licencia'), 'licencia');
          return { lineas: tramos(si).map(t => lTramo(t)), comparar: [['', si.length, r.licencias, nDias]], aparte: [yaPagado(no, lDia)] }; } },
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
          return { lineas: si.map(lMin), comparar: [['', suma(si, 'minutos'), r.min_feriado, fmtMin]], aparte: [yaPagado(no, lMin)], nota: 'Van al contador; la app no calcula su pago.' }; } },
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
      async function abrir(btn, fila, r, clave) {
        const mismo = abierto && abierto.btn === btn; cerrar(false); if (mismo) return;
        const id = 'det-' + (++n);
        const panel = h('div', { class: 'det-panel', id, role: 'region', 'aria-label': `Detalle de ${C[clave].titulo.toLowerCase()} de ${r.nombre}` }, h('p', { class: 'muted' }, 'Cargando el detalle…'));
        panel.addEventListener('keydown', e => { if (e.key === 'Escape') cerrar(true); });
        const tr = h('tr', { class: 'det-fila' }, h('td', { colspan: fila.cells.length }, panel));
        fila.after(tr); btn.setAttribute('aria-expanded', 'true'); btn.setAttribute('aria-controls', id); btn.classList.add('det-activo');
        abierto = { btn, tr };
        panel.style.width = Math.max(240, Math.min(720, (caja ? caja.clientWidth : 360), tabla.offsetWidth) - 4) + 'px';   // que quepa en lo visible de la caja
        try { const D = await datosDe(r.trabajador_id); if (!abierto || abierto.tr !== tr) return; fill(panel, contenido(C[clave], r, D)); }
        catch (e) { if (abierto && abierto.tr === tr) fill(panel, h('p', { class: 'msg err' }, 'No se pudo leer el detalle: ' + (e.message || e)), h('button', { type: 'button', class: 'btn sm sec det-cerrar', onclick: () => cerrar(true) }, 'Cerrar')); }
        if (abierto && abierto.tr === tr && panel.scrollIntoView) panel.scrollIntoView({ block: 'nearest' });
      }

      // ---------- cifras que se pueden tocar ----------
      const ths = [...tabla.tHead.rows[0].cells].map(c => c.textContent.trim());
      const filas = [...tabla.tBodies[0].rows];
      filas.forEach((fila, j) => {
        const r = res[j]; if (!r || fila.cells[0].textContent !== r.nombre) return;
        ths.forEach((t, i) => {
          const col = COLUMNAS[t], td = fila.cells[i]; if (!col || !td || !(num(col[1](r)) > 0)) return;
          const clave = col[0], cifra = td.textContent;
          const btn = h('button', { type: 'button', class: 'det-link', 'aria-expanded': 'false', title: 'Ver el detalle', 'aria-label': `${cifra}: ver detalle de ${C[clave].titulo.toLowerCase()} de ${r.nombre}` }, ...td.childNodes);
          btn.addEventListener('click', () => abrir(btn, fila, r, clave));
          btn.addEventListener('keydown', e => { if (e.key === 'Escape' && abierto && abierto.btn === btn) cerrar(true); });
          td.classList.add('det-td'); td.replaceChildren(btn);
        });
      });
      if (caja && filas.length) caja.before(h('p', { class: 'muted', id: 'det-ayuda' }, 'Toca una cifra subrayada para ver a qué días o movimientos corresponde.'));
    }
  };
})(window);
