/* Pestaña «Cierre» (solo gerencia): cerrar el mes, exportar al contador, importar sus liquidaciones y comparar.
   Usa las utilidades de app.js que recibe en ctx. */
(g => {
  g.VistaCierre = async (ctx, box) => {
    const { h, fill, add, sb, ok, run, aviso, S, clp, dmy, mesPago, parEmpresa } = ctx;
    const L = g.Liquidacion, X = g.Exportar;
    const ultimo = mesPago(await ok(parEmpresa()));
    let ym = ultimo, resultados = [];
    const cuerpo = h('div');
    add(box, h('h2', {}, 'Cierre para el contador'),
      h('div', { class: 'field' }, h('label', { for: 'cym' }, 'Mes que se paga'), h('input', { id: 'cym', type: 'month', value: ym, max: ultimo, onchange: e => { ym = e.target.value || ultimo; resultados = []; run(cargar); } })), cuerpo);

    const bajar = (nombre, bytes) => {
      const a = h('a', { href: URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })), download: nombre });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    };
    const nombreArchivo = (que, c) => `${que} ${S.empresa.nombre} ${c.mes.slice(0, 7)} v${c.version}.xlsx`;

    function excelCierre(c) {
      const cols = X.columnasDe(c.filas);   // 015: la columna del aguinaldo (informativa) solo si alguien lo tiene
      const filas = [[`${S.empresa.nombre} — resumen para el contador — ${c.mes.slice(0, 7)}`], [`Asistencia, horas, turnos y fiados del ${dmy(c.desde)} al ${dmy(c.hasta)} · versión ${c.version}`], [],
        cols.map(k => k[0]), ...c.filas.map(f => cols.map(k => k[1](f)))];
      bajar(nombreArchivo('Resumen contador', c), X.xlsx([{ nombre: 'Resumen', filas, anchos: cols.map(k => k[2]), negrita: [0, 3] }]));
    }
    // PDF: una página por trabajador, con la impresión del navegador («Guardar como PDF»)
    function imprimir(c) {
      document.getElementById('imprimir')?.remove();
      const dinero = /^(Sueldo|Pago|Bonos|Colación|Movilización|Anticipos|Cuota|Fiados|Otros|Aguinaldo)/;
      const cols = X.columnasDe(c.filas);
      const hoja = f => h('section', { class: 'ficha' },
        h('h1', {}, f.nombre), h('p', {}, `${S.empresa.nombre} · ${c.mes.slice(0, 7)} · del ${dmy(c.desde)} al ${dmy(c.hasta)} · versión ${c.version}`),
        h('table', {}, h('tbody', {}, cols.slice(1).map(k => { const v = k[1](f); return h('tr', {}, h('th', {}, k[0]), h('td', {}, typeof v === 'number' && dinero.test(k[0]) ? clp(v) : v == null || v === '' ? '—' : String(v))); }))));
      document.body.append(h('div', { id: 'imprimir' }, c.filas.map(hoja)));
      const titulo = document.title; document.title = `Resumen contador ${S.empresa.nombre} ${c.mes.slice(0, 7)} v${c.version}`;
      g.print(); document.title = titulo;
    }

    async function cargarPDFJS() {
      if (!g.__pdfjs) { g.__pdfjs = await import('./vendor/pdf.min.js'); g.__pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.js'; }
      return g.__pdfjs;
    }
    async function importar(archivos) {
      const pdfjs = await cargarPDFJS(), mes = ym + '-01', vistos = new Map();
      resultados = [];
      for (const a of archivos) {
        let paginas;
        try { paginas = await L.leerPDF(pdfjs, new Uint8Array(await a.arrayBuffer())); }
        catch (e) { resultados.push({ archivo: a.name, error: 'no se pudo abrir como PDF' }); continue; }
        for (const l of paginas) {
          const donde = a.name + (paginas.length > 1 ? ` (pág. ${l.pagina})` : '');
          let error = null;
          if (!l.ok) error = 'no se pudo leer completa: ' + l.problemas.join('; ');
          else if (L.rutN(l.rut_empresa) !== L.rutN(S.empresa.rut)) error = `es de otra empresa (RUT ${l.rut_empresa})`;
          else if (l.mes !== mes) error = `es de otro mes (${l.mes.slice(0, 7)})`;
          else if (vistos.has(L.rutN(l.rut))) error = `repetida: la misma persona ya venía en ${vistos.get(L.rutN(l.rut))}`;
          if (error) { resultados.push({ archivo: donde, error }); continue; }
          vistos.set(L.rutN(l.rut), donde);
          const { problemas, ok: _ok, pagina, ...datos } = l;
          await ok(sb.from('liquidaciones').upsert({ empresa_id: S.empresa.id, mes, rut: L.rutN(l.rut), nombre: l.nombre, datos, archivo: a.name }, { onConflict: 'empresa_id,mes,rut' }));
          resultados.push({ archivo: donde, nombre: l.nombre });
        }
      }
      const n = resultados.filter(r => !r.error).length, malas = resultados.length - n;
      aviso(`${n} liquidación(es) importada(s)` + (malas ? `; ${malas} NO se importaron (ver el detalle).` : '.'), malas > 0);
      await cargar();
    }

    const valor = (i, v) => (v == null ? 'sin dato' : i.dinero ? clp(v) : Number(v).toLocaleString('es-CL', { maximumFractionDigits: 2 }));
    const tabla = (items) => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Concepto', 'Enviamos', 'Contador', 'Diferencia'].map(x => h('th', {}, x)))),
      h('tbody', {}, items.map(i => h('tr', { class: i.estado === 'igual' ? '' : 'dif' }, h('td', {}, i.titulo), h('td', {}, valor(i, i.enviado)), h('td', {}, valor(i, i.contador)),
        h('td', {}, i.estado === 'igual' ? '✓' : i.diferencia == null ? 'revisar' : (i.diferencia > 0 ? '+' : '') + valor(i, i.diferencia)))))));
    function excelComparacion(c, R) {
      const filas = [[`${S.empresa.nombre} — comparación con el contador — ${c.mes.slice(0, 7)} (cierre versión ${c.version})`], ['Diferencia = contador − enviado'], [],
        ['Nombre', 'RUT', 'Concepto', 'Enviamos', 'Contador', 'Diferencia', 'Resultado']];
      for (const p of R.personas) {
        p.items.forEach(i => filas.push([p.nombre, p.rut, i.titulo, i.enviado, i.contador, i.diferencia, i.estado === 'igual' ? 'igual' : i.estado === 'difiere' ? 'DIFIERE' : 'sin dato enviado']));
        p.noReconocidas.forEach(([k, v]) => filas.push([p.nombre, p.rut, k, null, v, null, 'línea no reconocida']));
      }
      R.sinLiquidacion.forEach(s => filas.push([s.nombre, '', '', null, null, null, s.motivo]));
      R.sobran.forEach(s => filas.push([s.nombre, s.rut, '', null, null, null, 'liquidación sin persona en el cierre']));
      bajar(nombreArchivo('Comparación', c), X.xlsx([{ nombre: 'Comparación', filas, anchos: [34, 14, 28, 13, 13, 13, 30], negrita: [0, 3] }]));
    }

    async function cargar() {
      const mes = ym + '-01';
      const [cierres, liqs] = await Promise.all([
        ok(sb.from('cierres').select('*').eq('empresa_id', S.empresa.id).eq('mes', mes).order('version', { ascending: false })),
        ok(sb.from('liquidaciones').select('*').eq('empresa_id', S.empresa.id).eq('mes', mes).order('nombre'))]);
      const c = cierres[0], conf = h('div');
      const cerrar = () => run(async () => {
        const r = await ok(sb.rpc('cerrar_mes', { p_empresa: S.empresa.id, p_mes: mes }));
        aviso(`Mes cerrado: versión ${[].concat(r)[0].version}.`, false); await cargar();
      });
      const pedirCierre = () => fill(conf, h('div', { class: 'sub', id: 'confirmar-cierre' },
        h('p', {}, c ? `Se creará la versión ${c.version + 1} con los datos de ahora. La anterior se conserva.` : 'Se guardará una copia fija de los datos de ahora, que es la que se envía al contador.'),
        h('button', { class: 'btn sm', onclick: cerrar }, 'Confirmar cierre')));
      const archivo = h('input', { type: 'file', accept: 'application/pdf,.pdf', multiple: true, id: 'liq-archivos', onchange: e => { const f = [...e.target.files]; if (f.length) { aviso('Leyendo liquidaciones…', false); run(() => importar(f)); } } });
      const R = c && liqs.length ? L.comparar(c.filas, liqs.map(x => x.datos)) : null;
      // 015: aguinaldo pagado fuera de la plataforma. SOLO informativo: ni se suma ni se resta, y el comparador no lo mira.
      const agu = f => Number((f && f.aguinaldo_pagado) || 0);
      const conAgu = c ? c.filas.filter(f => agu(f) > 0) : [];
      const aguDe = p => agu(c.filas.find(f => f.rut && L.rutN(f.rut) === L.rutN(p.rut)));
      fill(cuerpo,
        h('div', { class: 'card', id: 'card-cierre' }, h('h3', {}, '1. Cerrar y enviar'),
          c ? h('p', {}, h('strong', {}, `Versión ${c.version}`), ` · cerrada el ${new Date(c.creado_en).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' })} · ${c.filas.length} personas · del ${dmy(c.desde)} al ${dmy(c.hasta)}`)
            : h('p', { class: 'muted' }, 'Este mes todavía no se cierra.'),
          c && c.avisos.length > 0 && h('div', { class: 'msg err', id: 'avisos-cierre' }, c.avisos.map(a => h('div', {}, '• ' + a))),
          conAgu.length > 0 && h('p', { class: 'msg', id: 'aguinaldo-cierre' }, `Aguinaldo pagado (informativo, no se suma ni se resta): ${conAgu.length} persona(s) · ${clp(conAgu.reduce((s, f) => s + agu(f), 0))}. Va en una columna aparte del Excel y en la ficha de cada persona.`),
          c && h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => excelCierre(c) }, 'Descargar Excel'), h('button', { class: 'btn sm', onclick: () => imprimir(c) }, 'PDF por trabajador')),
          h('button', { class: 'btn sm sec', style: 'margin-top:8px', onclick: pedirCierre }, c ? 'Volver a cerrar' : 'Cerrar mes'), conf,
          cierres.length > 1 && h('details', {}, h('summary', {}, `Versiones anteriores (${cierres.length - 1})`),
            cierres.slice(1).map(v => h('div', { class: 'row', style: 'margin:4px 0' }, h('span', { class: 'grow muted' }, `Versión ${v.version} · ${v.filas.length} personas`), h('button', { class: 'btn sm sec', onclick: () => excelCierre(v) }, 'Excel'))))),
        h('div', { class: 'card', id: 'card-liq' }, h('h3', {}, '2. Liquidaciones del contador'),
          h('p', { class: 'muted' }, 'Sube los PDF (varios a la vez). Se leen en este equipo; se guardan las cifras, no el archivo. Volver a subir una la reemplaza.'),
          h('div', { class: 'field' }, h('label', { for: 'liq-archivos' }, 'Archivos PDF'), archivo),
          h('p', { id: 'liq-cuenta' }, `${liqs.length} liquidación(es) cargada(s) de este mes.`),
          resultados.filter(r => r.error).map(r => h('div', { class: 'msg err mala' }, `${r.archivo}: ${r.error}`)),
          liqs.length > 0 && h('details', {}, h('summary', {}, 'Ver cargadas'), liqs.map(l => h('div', { class: 'row', style: 'margin:4px 0' }, h('span', { class: 'grow muted' }, `${l.nombre} · ${l.archivo || ''}`),
            h('button', { class: 'btn sm sec', onclick: () => run(async () => { await ok(sb.from('liquidaciones').delete().eq('id', l.id).select()); aviso('Quitada: ' + l.nombre, false); await cargar(); }) }, 'Quitar'))))),
        h('div', { class: 'card', id: 'card-comp' }, h('h3', {}, '3. Comparación'),
          !c ? h('p', { class: 'muted' }, 'Primero cierra el mes: se compara contra lo que se envió.') : !liqs.length ? h('p', { class: 'muted' }, 'Faltan las liquidaciones.') : [
            h('p', { id: 'comp-resumen' }, h('strong', {}, `${R.conDiferencias} con diferencias · ${R.personas.length - R.conDiferencias} iguales · ${R.sinLiquidacion.length} sin liquidación · ${R.sobran.length} que sobran`)),
            h('p', { class: 'muted' }, `Contra el cierre versión ${c.version}. No se comparan gratificación, AFP, salud, cesantía ni impuesto.`),
            h('button', { class: 'btn sm', onclick: () => excelComparacion(c, R) }, 'Descargar comparación'),
            ...R.sinLiquidacion.map(s => h('div', { class: 'msg err falta' }, `${s.nombre}: ${s.motivo}`)),
            ...R.sobran.map(s => h('div', { class: 'msg err sobra' }, `${s.nombre} (${s.rut}): hay liquidación y no está en el cierre`)),
            ...R.personas.map(p => h('div', { class: 'sub persona-comp', 'data-persona': p.nombre },
              h('div', { class: 'row' }, h('strong', { class: 'grow' }, p.nombre), h('span', { class: 'badge ' + (p.diferencias ? 'bad' : 'ok') }, p.diferencias ? `${p.diferencias} diferencia(s)` : 'igual')),
              aguDe(p) > 0 && h('div', { class: 'muted aguinaldo-persona' }, `Aguinaldo pagado ${clp(aguDe(p))} (informativo: no se suma ni se resta)`),
              p.diferencias > 0 && tabla(p.items.filter(i => i.estado !== 'igual')),
              p.noReconocidas.map(([k, v]) => h('div', { class: 'msg err' }, `Línea que la plataforma no reconoce: ${k} ${clp(v)}`)),
              h('details', {}, h('summary', {}, 'Ver todo'), tabla(p.items))))]));
    }
    await run(cargar);
  };
})(globalThis);
