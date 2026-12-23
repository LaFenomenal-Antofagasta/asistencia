/* Excel sin librerías (zip sin compresión + XML) y columnas del resumen que se envía al contador.
   Lo interno NO sale: consumos que no se descuentan, % del sueldo, valor hora. */
(g => {
  const TABLA = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = TABLA[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const enc = new TextEncoder();
  function zip(archivos) {
    const partes = [], dir = []; let pos = 0;
    const u16 = v => [v & 255, (v >> 8) & 255], u32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    for (const [nombre, contenido] of archivos) {
      const n = enc.encode(nombre), d = enc.encode(contenido), c = crc(d);
      const comun = [...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(d.length), ...u32(d.length), ...u16(n.length), ...u16(0)];
      const local = new Uint8Array([...u32(0x04034b50), ...comun]);
      partes.push(local, n, d);
      dir.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...comun, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(pos)]), n);
      pos += local.length + n.length + d.length;
    }
    const largoDir = dir.reduce((a, b) => a + b.length, 0);
    const fin = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(archivos.length), ...u16(archivos.length), ...u32(largoDir), ...u32(pos), ...u16(0)]);
    const todo = [...partes, ...dir, fin], out = new Uint8Array(todo.reduce((a, b) => a + b.length, 0));
    let o = 0; for (const p of todo) { out.set(p, o); o += p.length; }
    return out;
  }
  const x = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const col = i => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
  // hojas: [{ nombre, filas: [[celda]], anchos: [n], negrita: [índices de fila] }]; número → número, resto → texto
  function xlsx(hojas) {
    const cab = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const hoja = h => `${cab}<worksheet xmlns="${ns}">` +
      (h.anchos ? `<cols>${h.anchos.map((a, i) => `<col min="${i + 1}" max="${i + 1}" width="${a}" customWidth="1"/>`).join('')}</cols>` : '') +
      `<sheetData>${h.filas.map((f, r) => `<row r="${r + 1}">${f.map((v, c) => {
        const ref = col(c) + (r + 1), neg = (h.negrita || []).includes(r);
        if (v == null || v === '') return '';
        if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}" s="${neg ? 1 : Number.isInteger(v) ? 2 : 3}"><v>${v}</v></c>`;
        return `<c r="${ref}" t="inlineStr"${neg ? ' s="1"' : ''}><is><t xml:space="preserve">${x(v)}</t></is></c>`;
      }).join('')}</row>`).join('')}</sheetData></worksheet>`;
    const estilos = `${cab}<styleSheet xmlns="${ns}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders>' +
      '<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="3" applyNumberFormat="1"/><xf numFmtId="4" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    return zip([
      ['[Content_Types].xml', `${cab}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `${cab}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `${cab}<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>${hojas.map((h, i) => `<sheet name="${x(h.nombre.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `${cab}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${hojas.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', estilos],
      ...hojas.map((h, i) => [`xl/worksheets/sheet${i + 1}.xml`, hoja(h)]),
    ]);
  }

  const n = v => (v == null ? null : Number(v));
  const horas = m => Math.round(Number(m || 0) / 60 * 100) / 100;
  const si = (f, v) => (f.estado === 'pendiente' && v == null ? 'pendiente' : f.estado === 'art22' && v == null ? 'no aplica' : n(v));
  // [título, valor, ancho]
  const AGUINALDO = 'Aguinaldo pagado (informativo, no se suma)';
  const COLUMNAS = [
    ['Nombre', f => f.nombre, 34], ['RUT', f => f.rut || 'sin RUT', 14], ['Cargo', f => f.cargo || '', 22],
    ['Jornada', f => (f.estado === 'art22' ? 'art. 22' : f.horas_semanales == null ? 'sin contrato' : (f.tipo_jornada === 'part_time' ? 'part time ' : '') + Number(f.horas_semanales) + ' h'), 14],
    ['Sueldo base contrato', f => si(f, f.sueldo_base), 14], ['Días a pagar', f => n(f.dias_pagados), 9], ['Ausencias', f => n(f.ausencias), 9], ['Licencias', f => n(f.licencias), 9],
    ['Horas extra', f => horas(f.min_extra_aprobados), 9], ['Horas mes anterior', f => horas(f.min_mes_anterior), 10],
    ['Horas feriado', f => horas(f.min_feriado), 9], ['Domingos', f => n(f.n_domingos), 9], ['Turnos extra', f => Number(f.turnos_extra) + Number(f.turnos_finde), 9],
    ['Sueldo base del mes', f => si(f, f.base_mes), 14], ['Pago horas extra', f => si(f, f.pago_horas_extra), 13], ['Pago domingos', f => si(f, f.pago_domingos), 13],
    ['Pago turnos', f => n(f.pago_turnos), 12], ['Bonos fijos', f => n(f.bonos_fijos_mes), 12], ['Bonos variables', f => n(f.bonos_variables), 12],
    ['Colación', f => si(f, f.colacion_mes), 12], ['Movilización', f => si(f, f.movilizacion_mes), 12],
    ['Anticipos', f => n(f.anticipos), 12], ['Cuota préstamo', f => n(f.cuotas_prestamo), 12], ['Fiados a descontar', f => n(f.consumo), 12], ['Otros descuentos', f => n(f.otros_descuentos), 12],
    // 015: SOLO informativo (se pagó fuera de la plataforma): no está en ninguna de las columnas de arriba
    [AGUINALDO, f => (Number(f.aguinaldo_pagado) > 0 ? Number(f.aguinaldo_pagado) : null), 16],
    ['Detalle', f => f.detalle || '', 60],
  ];
  // La columna del aguinaldo sale solo si alguien del cierre lo tiene (los demás meses quedan igual que antes)
  const columnasDe = filas => COLUMNAS.filter(k => k[0] !== AGUINALDO || filas.some(f => Number(f.aguinaldo_pagado) > 0));

  g.Exportar = { xlsx, zip, COLUMNAS, columnasDe };
})(globalThis);
