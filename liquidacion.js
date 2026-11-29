/* Lectura de liquidaciones (formato Nubox) y comparación contra lo que se le envió al contador.
   Sin acceso a la base ni a la pantalla: recibe datos y devuelve datos (se prueba en pruebas/prueba_008*.mjs).
   Regla: lo que no se puede leer o no cuadra se informa; nunca se da por correcto. */
(g => {
  const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
  const MONTO = /^-?\d{1,3}(\.\d{3})*$/;
  const num = s => Number(String(s).replace(/\./g, '').replace(',', '.'));
  const rutN = r => String(r || '').replace(/[^0-9kK]/g, '').toUpperCase();

  // items de pdf.js (una página) → filas de arriba hacia abajo, cada una con sus trozos de izquierda a derecha
  function filas(items) {
    const out = [];
    for (const i of items) {
      if (!i.str || !i.str.trim()) continue;
      const y = i.transform[5], x = i.transform[4];
      let f = out.find(f => Math.abs(f.y - y) < 3);
      if (!f) out.push(f = { y, c: [] });
      f.c.push({ x, s: i.str.trim() });
    }
    out.sort((a, b) => b.y - a.y);
    out.forEach(f => f.c.sort((a, b) => a.x - b.x));
    return out;
  }
  const texto = f => (f ? f.c.map(t => t.s).join(' ') : '');

  // Una página → liquidación. Devuelve { ok, problemas[], ... }
  function leerPagina(items) {
    const F = filas(items), P = [];
    const idx = re => F.findIndex(f => re.test(texto(f)));
    const r = { problemas: P, haberes: [], descuentos: [] };
    if (idx(/LIQUIDACION DE SUELDO/) < 0) return { ok: false, problemas: ['no parece una liquidación de sueldo'], haberes: [], descuentos: [] };

    const mm = /MES DE\s*:\s*([A-ZÁÉÍÓÚ]+)\s+del\s+(\d{4})/i.exec(texto(F[idx(/MES DE/)]));
    const n = mm ? MESES.indexOf(mm[1].toUpperCase()) : -1;
    if (n >= 0) r.mes = `${mm[2]}-${String(n + 1).padStart(2, '0')}-01`; else P.push('no se pudo leer el mes');

    const iE = idx(/RAZON SOCIAL/);
    const e = iE >= 0 ? /(\d{1,2}\.\d{3}\.\d{3}-[\dkK])/.exec(texto(F[iE + 1])) : null;
    if (e) r.rut_empresa = e[1]; else P.push('no se pudo leer el RUT de la empresa');

    const iT = idx(/R\.U\.T\..*TRABAJADOR/);
    const t = iT >= 0 && F[iT + 1] ? /^(\d{1,2}\.\d{3}\.\d{3}-[\dkK])$/.exec(F[iT + 1].c[0].s) : null;
    if (t) { r.rut = t[1]; r.nombre = F[iT + 1].c.slice(1).filter(c => c.x < 500).map(c => c.s).join(' '); } else P.push('no se pudo leer el RUT del trabajador');

    const iH = F.findIndex(f => /HABERES/.test(texto(f)) && /DESCUENTOS/.test(texto(f)));
    const iF = idx(/TOTAL HABERES\s*:/);
    if (iH < 0 || iF < 0 || iF < iH) { P.push('no se encontró el cuadro de haberes y descuentos'); return Object.assign(r, { ok: false }); }

    const iD = idx(/DIAS.*HH EXTRAS/);
    if (iD >= 0 && F[iD + 1] && F[iD + 1].c.length >= 2) { r.dias = num(F[iD + 1].c[0].s); r.hh_extras = num(F[iD + 1].c[1].s); }
    if (!Number.isFinite(r.dias) || !Number.isFinite(r.hh_extras)) P.push('no se pudieron leer los días y las horas extra');
    r.hh_domingo = 0;
    const iDom = F.findIndex((f, i) => i < iH && /^HORAS DOMINGO/.test(texto(f)));
    if (iDom >= 0) { const v = num(texto(F[iDom + 1])); if (Number.isFinite(v)) r.hh_domingo = v; else P.push('no se pudieron leer las horas de domingo'); }

    // columna de la derecha = descuentos: empieza un poco a la izquierda del primer rótulo de esa columna
    const encab = F[iH].c.find(c => /DESCUENTOS/.test(c.s));
    const corte = encab.x - 115;
    for (const f of F.slice(iH + 1, iF)) {
      for (const [lado, trozos] of [['haberes', f.c.filter(c => c.x < corte)], ['descuentos', f.c.filter(c => c.x >= corte)]]) {
        if (!trozos.length) continue;
        const ult = trozos[trozos.length - 1].s, nombre = trozos.slice(0, -1).map(c => c.s).join(' ').replace(/\s+/g, ' ');
        if (trozos.length < 2 || !MONTO.test(ult)) { P.push(`línea sin leer: «${trozos.map(c => c.s).join(' ')}»`); continue; }
        r[lado].push([nombre, num(ult)]);
      }
    }
    const pie = texto(F[iF]) + ' ' + F.slice(iF + 1, iF + 3).map(texto).join(' ');
    const tot = re => { const m = re.exec(pie); return m ? num(m[1]) : null; };
    r.total_haberes = tot(/TOTAL HABERES\s*:\s*([\d.]+)/);
    r.total_descuentos = tot(/TOTAL DESCUENTOS\s*:\s*([\d.]+)/);
    r.liquido = tot(/ALCANCE LIQUIDO\s*:\s*([\d.]+)/);
    // control de lectura: las líneas tienen que sumar los totales impresos
    const suma = l => l.filter(([k]) => !/^TOTAL/.test(k)).reduce((a, [, v]) => a + v, 0);
    if (r.total_haberes == null || suma(r.haberes) !== r.total_haberes) P.push(`las líneas de haberes suman ${suma(r.haberes)} y el total impreso es ${r.total_haberes}`);
    if (r.total_descuentos == null || suma(r.descuentos) !== r.total_descuentos) P.push(`las líneas de descuentos suman ${suma(r.descuentos)} y el total impreso es ${r.total_descuentos}`);
    if (r.liquido == null || r.total_haberes - r.total_descuentos !== r.liquido) P.push('haberes menos descuentos no da el líquido impreso');
    r.ok = P.length === 0;
    return r;
  }

  // PDF completo (una liquidación por página). pdfjs = módulo ya cargado.
  async function leerPDF(pdfjs, datos) {
    const doc = await pdfjs.getDocument({ data: datos, isEvalSupported: false }).promise;
    const out = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const items = (await (await doc.getPage(n)).getTextContent()).items;
      out.push(Object.assign(leerPagina(items), { pagina: n }));
    }
    await doc.destroy();
    return out;
  }

  // ---------- comparación ----------
  const CALCULA_EL_CONTADOR = /^(GRATIFICACION|PREVISION|SALUD|SEGURO CESANTIA|IMPUESTO UNICO|ADICIONAL|TOTAL )/;
  const CONCEPTOS = [   // [clave, título, es dinero, lo enviado (fila del cierre), qué líneas de la liquidación]
    ['dias', 'Días', false, f => f.dias_pagados, l => l.dias],
    ['hh_extras', 'Horas extra', false, (f, e) => (e.art22 ? 0 : (Number(f.min_extra_aprobados) + Number(f.min_mes_anterior || 0)) / 60), l => l.hh_extras],
    ['hh_domingo', 'Horas de domingo', false, (f, e) => (e.art22 || e.sinDomingo ? 0 : Number(f.n_domingos) * 8), l => l.hh_domingo],
    ['base', 'Sueldo base', true, f => f.base_mes, null, /^SUELDO BASE$/],
    ['extra', 'Pago horas extra', true, (f, e) => (e.art22 ? 0 : f.pago_horas_extra), null, /^HORAS EXTRA/],
    ['domingo', 'Pago domingos', true, (f, e) => (e.art22 ? 0 : f.pago_domingos), null, /^HORAS DOMINGO/],
    ['bonos', 'Bonos y turnos', true, f => Number(f.bonos_fijos_mes) + Number(f.bonos_variables) + Number(f.pago_turnos), null, /(^BONO|TURNO)/],
    ['colacion', 'Colación', true, f => f.colacion_mes, null, /^ASIGNACION COLACION/],
    ['movilizacion', 'Movilización', true, f => f.movilizacion_mes, null, /^ASIGNACION MOVILIZACION/],
    ['anticipo', 'Anticipos', true, f => f.anticipos, null, /^ANTICIPO/],
    ['prestamo', 'Cuota de préstamo', true, f => f.cuotas_prestamo, null, /PRESTAMO/],
    ['fiados', 'Fiados', true, f => f.consumo, null, /^FIADOS/],
    ['otros', 'Otros descuentos', true, f => f.otros_descuentos, null, /^OTROS? DESCUENTO/],
  ];

  function compararPersona(f, l) {
    const e = { art22: f.estado === 'art22', sinDomingo: f.tipo_jornada === 'part_time' && Number(f.pago_domingos) === 0 };
    const lineas = [...l.haberes, ...l.descuentos], usadas = new Set();
    const items = CONCEPTOS.map(([clave, titulo, dinero, enviado, directo, re]) => {
      const bruto = enviado(f, e);
      const env = bruto == null ? null : Number(bruto);
      let cont, detalle = [];
      if (directo) cont = directo(l);
      else {
        lineas.forEach((x, i) => { if (!usadas.has(i) && re.test(x[0]) && !CALCULA_EL_CONTADOR.test(x[0])) { usadas.add(i); detalle.push(x); } });
        cont = detalle.reduce((a, [, v]) => a + v, 0);
      }
      const estado = env == null ? 'sin_dato' : Math.abs(env - cont) < 0.005 ? 'igual' : 'difiere';
      return { clave, titulo, dinero, enviado: env, contador: cont, diferencia: env == null ? null : Math.round((cont - env) * 100) / 100, estado, detalle };
    });
    const noReconocidas = lineas.filter((x, i) => !usadas.has(i) && !CALCULA_EL_CONTADOR.test(x[0]));
    return { items, noReconocidas };
  }

  // filas = filas del cierre; liqs = liquidaciones leídas (objetos de leerPagina). Se asocian por RUT.
  function comparar(filasCierre, liqs) {
    const porRut = new Map(liqs.map(l => [rutN(l.rut), l]));
    const usados = new Set(), personas = [], sinLiquidacion = [];
    for (const f of filasCierre) {
      const k = rutN(f.rut), l = k && porRut.get(k);
      if (!l) { sinLiquidacion.push({ nombre: f.nombre, motivo: k ? 'no llegó su liquidación' : 'en la plataforma no tiene RUT: no se puede asociar' }); continue; }
      usados.add(k);
      const c = compararPersona(f, l);
      const difs = c.items.filter(i => i.estado !== 'igual').length + c.noReconocidas.length;
      personas.push(Object.assign({ nombre: f.nombre, rut: f.rut, diferencias: difs, liquido: l.liquido }, c));
    }
    personas.sort((a, b) => b.diferencias - a.diferencias || (a.nombre < b.nombre ? -1 : 1));
    const sobran = liqs.filter(l => !usados.has(rutN(l.rut))).map(l => ({ nombre: l.nombre, rut: l.rut }));
    return { personas, sinLiquidacion, sobran, conDiferencias: personas.filter(p => p.diferencias).length };
  }

  g.Liquidacion = { leerPagina, leerPDF, comparar, rutN, filas };
})(globalThis);
