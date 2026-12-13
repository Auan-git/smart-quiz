const { readFileAsText, extractDocxText } = (() => {
  // ============================================================
  // 文件读取（全部本地完成，不依赖外部 CDN）
  // ============================================================
  async function readFileAsText(file) {
    const name = file.name.toLowerCase();
    const buf = await file.arrayBuffer();
    if (name.endsWith('.docx')) {
      return extractDocxText(buf);
    }
    if (name.endsWith('.pdf')) {
      return extractPdfText(buf);
    }
    if (name.endsWith('.xlsx') || name.endsWith('.csv')) {
      return extractSpreadsheetText(buf, name);
    }
    if (name.endsWith('.xls')) {
      throw new Error('暂不支持旧版 .xls 格式，请另存为 .xlsx 或 .csv 后上传');
    }
    // 纯文本：先按 UTF-8 严格解码，失败则尝试 GBK
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      try { return new TextDecoder('gbk').decode(buf); }
      catch { return new TextDecoder('utf-8').decode(buf); }
    }
  }

  // 轻量 docx 文本提取：读取 ZIP 中的 word/document.xml 并抽取文字
  async function extractDocxText(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const dv = new DataView(arrayBuffer);

    // 1. 定位 End Of Central Directory
    let eocd = -1;
    const minScan = Math.max(0, bytes.length - 22 - 65536);
    for (let i = bytes.length - 22; i >= minScan; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是有效的 .docx 文件（ZIP 结构损坏）');

    // 2. 在中央目录中查找 word/document.xml
    const cdCount = dv.getUint16(eocd + 10, true);
    let off = dv.getUint32(eocd + 16, true);
    let entry = null;
    const utf8 = new TextDecoder('utf-8');
    for (let n = 0; n < cdCount; n++) {
      if (off + 46 > bytes.length || dv.getUint32(off, true) !== 0x02014b50) break;
      const method = dv.getUint16(off + 10, true);
      const compSize = dv.getUint32(off + 20, true);
      const nameLen = dv.getUint16(off + 28, true);
      const extraLen = dv.getUint16(off + 30, true);
      const commentLen = dv.getUint16(off + 32, true);
      const localOff = dv.getUint32(off + 42, true);
      const fname = utf8.decode(bytes.subarray(off + 46, off + 46 + nameLen));
      if (fname === 'word/document.xml') {
        entry = { method, compSize, localOff };
        break;
      }
      off += 46 + nameLen + extraLen + commentLen;
    }
    if (!entry) throw new Error('docx 中未找到正文内容（word/document.xml）');
    if (!entry.compSize) throw new Error('docx 内容为空或格式异常');

    // 3. 读取本地头，定位数据起始
    const lo = entry.localOff;
    if (dv.getUint32(lo, true) !== 0x04034b50) throw new Error('docx 文件已损坏（本地头无效）');
    const lNameLen = dv.getUint16(lo + 26, true);
    const lExtraLen = dv.getUint16(lo + 28, true);
    const dataStart = lo + 30 + lNameLen + lExtraLen;
    const compBytes = bytes.subarray(dataStart, dataStart + entry.compSize);

    // 4. 解压（0=存储，8=deflate）
    let xmlBytes;
    if (entry.method === 0) {
      xmlBytes = compBytes;
    } else if (entry.method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('当前浏览器不支持解压 docx，请将文件另存为 .txt 后上传');
      }
      const stream = new Blob([compBytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      xmlBytes = new Uint8Array(await new Response(stream).arrayBuffer());
    } else {
      throw new Error('不支持的 docx 压缩格式（method ' + entry.method + '）');
    }

    // 5. XML → 纯文本
    const xml = new TextDecoder('utf-8').decode(xmlBytes);
    return xml
      .replace(/<w:tab\b[^>]*\/>/g, '\t')
      .replace(/<w:br\b[^>]*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<\/w:tc>/g, '\t')
      .replace(/<\/w:tr>/g, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'").replace(/&amp;/g, '&')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // ============================================================
  // PDF / Excel(表格) 导入：零依赖提取文字，复用本地/AI 解析双通道
  // ============================================================
  async function readZipEntry(arrayBuffer, entryName) {
    const bytes = new Uint8Array(arrayBuffer);
    const dv = new DataView(arrayBuffer);
    let eocd = -1;
    const minScan = Math.max(0, bytes.length - 22 - 65536);
    for (let i = bytes.length - 22; i >= minScan; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是有效的 .xlsx 文件（ZIP 结构损坏）');
    const cdCount = dv.getUint16(eocd + 10, true);
    let off = dv.getUint32(eocd + 16, true);
    let entry = null;
    const utf8 = new TextDecoder('utf-8');
    for (let n = 0; n < cdCount; n++) {
      if (off + 46 > bytes.length || dv.getUint32(off, true) !== 0x02014b50) break;
      const method = dv.getUint16(off + 10, true);
      const compSize = dv.getUint32(off + 20, true);
      const nameLen = dv.getUint16(off + 28, true);
      const extraLen = dv.getUint16(off + 30, true);
      const commentLen = dv.getUint16(off + 32, true);
      const localOff = dv.getUint32(off + 42, true);
      const fname = utf8.decode(bytes.subarray(off + 46, off + 46 + nameLen));
      if (fname === entryName) { entry = { method, compSize, localOff }; break; }
      off += 46 + nameLen + extraLen + commentLen;
    }
    if (!entry) return null;
    const lo = entry.localOff;
    const lNameLen = dv.getUint16(lo + 26, true);
    const lExtraLen = dv.getUint16(lo + 28, true);
    const dataStart = lo + 30 + lNameLen + lExtraLen;
    const compBytes = bytes.subarray(dataStart, dataStart + entry.compSize);
    if (entry.method === 0) return compBytes;
    if (entry.method === 8) {
      if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持解压 xlsx，请将文件另存为 .csv 后上传');
      const stream = new Blob([compBytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    throw new Error('不支持的压缩格式（method ' + entry.method + '）');
  }

  function decodeXml(s) {
    return String(s)
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
  }

  // CSV 解析（支持引号包裹、转义双引号、逗号/Tab 分隔）
  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', inQ = false;
    const s = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inQ) {
        if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
        else cell += c;
      } else if (c === '"') inQ = true;
      else if (c === ',' || c === '\t') { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.map(r => r.map(x => x.trim()));
  }

  // 表格行 → 题目伪文本（喂给「本地快速解析 / AI 解析」双通道）
  function rowsToQuestionText(rows) {
    const data = rows.filter(r => r.some(c => (c || '').trim()));
    if (!data.length) return '';
    const first = data[0] || [];
    const isHeader = data[0].some(c => /题干|题目|题面|question/i.test(c)) && data[0].some(c => /答案|answer/i.test(c));
    let stemCol = 0, ansCol = -1, expCol = -1;
    const optCols = [];
    let bodyRows = data;
    if (isHeader) {
      first.forEach((c, i) => {
        const t = c.toLowerCase();
        if (/题干|题目|题面|question/.test(t)) stemCol = i;
        else if (/答案|answer|正确答案/.test(t)) ansCol = i;
        else if (/解析|分析|详解|explanation|analysis/.test(t)) expCol = i;
        else if (/选项|option|^[a-h]$/.test(t)) optCols.push(i);
      });
      bodyRows = data.slice(1);
    } else {
      // 无表头：跳过纯序号列；答案列＝首个“多数样本行都像答案”的列
      const baseCol = data.every(r => /^\d+$/.test((r[0] || '').trim())) ? 1 : 0;
      stemCol = baseCol;
      const ansLike = (c) => /^(?:[A-Ha-h]{1,4}|正确|错误|对|错|√|×)$/.test(c);
      const sample = data.slice(0, 5);
      for (let i = baseCol + 1; i < first.length; i++) {
        if (sample.filter(r => ansLike((r[i] || '').trim())).length >= Math.max(1, Math.ceil(sample.length / 2))) { ansCol = i; break; }
      }
      const optEnd = ansCol > 0 ? ansCol : first.length;
      for (let i = baseCol + 1; i < optEnd; i++) optCols.push(i);
      if (ansCol >= 0 && ansCol + 1 < first.length) expCol = ansCol + 1;
    }
    const out = [];
    let n = 0;
    for (const r of bodyRows) {
      const stem = (r[stemCol] || '').trim();
      const opts = optCols.map(i => (r[i] || '').trim()).filter(Boolean);
      const ans = ansCol >= 0 ? (r[ansCol] || '').trim() : '';
      const exp = expCol >= 0 ? (r[expCol] || '').trim() : '';
      if (!stem && !opts.length) continue;
      n++;
      const lines = [n + '. ' + (stem || opts.join(' / '))];
      opts.forEach((o, i) => lines.push(String.fromCharCode(65 + i) + '. ' + o));
      if (ans) lines.push('答案：' + ans);
      if (exp) lines.push('解析：' + exp);
      out.push(lines.join('\n'));
    }
    return out.join('\n\n');
  }

  function colLetterToIndex(letters) {
    let n = 0;
    for (const ch of String(letters).toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  // xlsx / csv → 题目文本
  async function extractSpreadsheetText(arrayBuffer, name) {
    if (name.endsWith('.csv')) {
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(arrayBuffer); }
      catch { try { text = new TextDecoder('gbk').decode(arrayBuffer); } catch { text = new TextDecoder('utf-8').decode(arrayBuffer); } }
      return rowsToQuestionText(parseCsv(text));
    }
    const ssBytes = await readZipEntry(arrayBuffer, 'xl/sharedStrings.xml');
    const shared = [];
    if (ssBytes) {
      const ssXml = new TextDecoder('utf-8').decode(ssBytes);
      for (const m of ssXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
        shared.push(decodeXml([...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')));
      }
    }
    let sheetBytes = await readZipEntry(arrayBuffer, 'xl/worksheets/sheet1.xml');
    if (!sheetBytes) sheetBytes = await readZipEntry(arrayBuffer, 'xl/worksheets/sheet.xml');
    if (!sheetBytes) throw new Error('xlsx 中未找到工作表数据，请另存为 .csv 后上传');
    const sheetXml = new TextDecoder('utf-8').decode(sheetBytes);
    const rows = [];
    for (const rm of sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cm[1] || '';
        const rM = attrs.match(/r="([A-Z]+)\d+"/);   // 按列引用定位，兼容稀疏行
        const inner = cm[2] || '';
        const tM = attrs.match(/t="([^"]+)"/);
        const t = tM ? tM[1] : 'n';
        let val = '';
        if (t === 'inlineStr') {
          val = decodeXml([...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(''));
        } else {
          const vM = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
          val = vM ? vM[1] : '';
          if (t === 's') val = shared[parseInt(val, 10)] || '';
          else val = decodeXml(val);
        }
        const colIdx = rM ? colLetterToIndex(rM[1]) : cells.length;
        cells[colIdx] = val;
      }
      rows.push(cells);
    }
    const text = rowsToQuestionText(rows);
    if (!text.trim()) throw new Error('表格中未识别出题目行（请确认包含题干 / 选项 / 答案列）');
    return text;
  }

  // ============================================================
  // 轻量 PDF 文字层提取（零依赖）：FlateDecode/未压缩流 + Tj/TJ 算子 + ToUnicode CMap
  // ============================================================
  function pdfHexToStr(hex) {
    let out = '';
    const h = hex.replace(/\s+/g, '');
    for (let i = 0; i + 3 < h.length + 1; i += 4) out += String.fromCharCode(parseInt(h.slice(i, i + 4), 16) || 0);
    return out;
  }

  function decodePdfLiteral(s) {
    return s.replace(/\\([nrtbf()\\]|u[0-9A-Fa-f]{4}|[0-7]{1,3})/g, (all, g) => {
      if (g === 'n') return '\n';
      if (g === 'r') return '\r';
      if (g === 't') return '\t';
      if (g === 'b' || g === 'f') return '';
      if (g === '(' || g === ')' || g === '\\') return g;
      if (g[0] === 'u') return String.fromCharCode(parseInt(g.slice(1), 16));
      return String.fromCharCode(parseInt(g, 8));
    });
  }

  function mapPdfChars(str, cmap) {
    if (!cmap.size) return str;
    let out = '';
    for (let i = 0; i < str.length;) {
      const code2 = i + 1 < str.length ? (str.charCodeAt(i) << 8) | str.charCodeAt(i + 1) : -1;
      if (code2 >= 0 && cmap.has(code2)) { out += cmap.get(code2); i += 2; }
      else if (cmap.has(str.charCodeAt(i))) { out += cmap.get(str.charCodeAt(i)); i += 1; }
      else { out += str[i]; i += 1; }
    }
    return out;
  }

  async function extractPdfText(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const latin = new TextDecoder('latin1').decode(bytes);
    if (!latin.startsWith('%PDF')) throw new Error('不是有效的 PDF 文件');

    // 1. 收集所有流（内容流 + ToUnicode CMap）
    const streams = [];
    const streamRe = /stream\r?\n/g;
    let m;
    while ((m = streamRe.exec(latin))) {
      const dictStart = latin.lastIndexOf('obj', m.index);
      const dict = latin.slice(Math.max(0, dictStart), m.index);
      const end = latin.indexOf('endstream', m.index);
      if (end < 0) break;
      let data = bytes.subarray(m.index + m[0].length, end);
      while (data.length && (data[data.length - 1] === 10 || data[data.length - 1] === 13)) data = data.subarray(0, data.length - 1);
      const flate = /\/FlateDecode/.test(dict);
      let content = null;
      if (flate && typeof DecompressionStream !== 'undefined') {
        for (const fmt of ['deflate', 'deflate-raw']) {
          try {
            const s = new Blob([data]).stream().pipeThrough(new DecompressionStream(fmt));
            content = new Uint8Array(await new Response(s).arrayBuffer());
            break;
          } catch {}
        }
      } else if (!flate) {
        content = data;
      }
      if (content) streams.push({ text: new TextDecoder('latin1').decode(content) });
    }

    // 2. 合并 ToUnicode CMap（bfchar / bfrange）
    const cmap = new Map();
    for (const st of streams) {
      if (!/begincmap/.test(st.text)) continue;
      for (const bm of st.text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
        for (const pair of bm[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
          cmap.set(parseInt(pair[1], 16), pdfHexToStr(pair[2]));
        }
      }
      for (const bm of st.text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
        for (const trip of bm[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
          const lo = parseInt(trip[1], 16), hi = parseInt(trip[2], 16), dst = parseInt(trip[3], 16);
          for (let c = lo; c <= hi && c - lo < 65536; c++) cmap.set(c, String.fromCharCode(dst + (c - lo)));
        }
      }
    }

    // 3. 从内容流抽取文本算子
    const outLines = [];
    for (const st of streams) {
      if (!/\bBT\b/.test(st.text)) continue;
      let line = '';
      const opRe = /\(((?:\\.|[^\\()])*)\)\s*(?:Tj|TJ|'|")|\[((?:\\.|[^\]])*)\]\s*TJ|<([0-9A-Fa-f\s]*)>\s*(?:Tj|TJ|'|")|(T\*|Td|TD|ET)/g;
      let om;
      while ((om = opRe.exec(st.text))) {
        if (om[3] !== undefined || om[1] !== undefined) {
          const str = om[3] !== undefined ? pdfHexToStr(om[3]) : decodePdfLiteral(om[1]);
          line += mapPdfChars(str, cmap);
        } else if (om[2] !== undefined) {
          for (const sm of om[2].matchAll(/\(((?:\\.|[^\\()])*)\)|<([0-9A-Fa-f\s]*)>/g)) {
            const piece = sm[1] !== undefined ? decodePdfLiteral(sm[1]) : pdfHexToStr(sm[2] || '');
            line += mapPdfChars(piece, cmap);
          }
        } else if (om[4]) {
          if (line.trim()) { outLines.push(line.trim()); line = ''; }
        }
      }
      if (line.trim()) outLines.push(line.trim());
    }

    const text = outLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!text) throw new Error('PDF 中未提取到文字层（扫描版 PDF 请先转文字版，或用 AI/OCR 工具处理后再导入）');
    return text;
  }

  return { readFileAsText, extractDocxText };
})();
