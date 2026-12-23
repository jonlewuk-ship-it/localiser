/* Localizer text-file engine: read, parse, write, check. No DOM. */
(function (root) {
  "use strict";

  // Windows-1252 bytes 0x80-0x9F
  var CP_HI = [0x20AC,0,0x201A,0x0192,0x201E,0x2026,0x2020,0x2021,0x02C6,0x2030,0x0160,0x2039,0x0152,0,0x017D,0,
               0,0x2018,0x2019,0x201C,0x201D,0x2022,0x2013,0x2014,0x02DC,0x2122,0x0161,0x203A,0x0153,0,0x017E,0x0178];

  function decode(bytes) {
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b.length >= 3 && b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF)
      return { text: new TextDecoder("utf-8").decode(b.subarray(3)), enc: "utf8bom" };
    if (b.length >= 2 && b[0] === 0xFF && b[1] === 0xFE)
      return { text: new TextDecoder("utf-16le").decode(b.subarray(2)), enc: "utf16" };
    var ascii = true;
    for (var i = 0; i < b.length; i++) if (b[i] > 127) { ascii = false; break; }
    if (ascii) return { text: new TextDecoder("utf-8").decode(b), enc: "ansi" };
    try { return { text: new TextDecoder("utf-8", { fatal: true }).decode(b), enc: "utf8" }; }
    catch (e) {
      var s = "";
      for (var j = 0; j < b.length; j++) {
        var c = b[j];
        s += String.fromCharCode(c >= 0x80 && c <= 0x9F && CP_HI[c - 0x80] ? CP_HI[c - 0x80] : c);
      }
      return { text: s, enc: "ansi" };
    }
  }

  function encodeAnsi(text) {
    var out = new Uint8Array(text.length), bad = {}, n = 0;
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i), v = -1;
      if (c < 0x80 || (c >= 0xA0 && c <= 0xFF)) v = c;
      else { var k = CP_HI.indexOf(c); if (k >= 0 && c) v = 0x80 + k; }
      if (v < 0) { bad[text[i]] = 1; v = 0x3F; }
      out[n++] = v;
    }
    return { bytes: out, bad: Object.keys(bad) };
  }

  function encode(text, enc) {
    if (enc === "ansi") return encodeAnsi(text);
    var u = new TextEncoder().encode(text);
    if (enc === "utf8bom") { var o = new Uint8Array(u.length + 3); o.set([0xEF, 0xBB, 0xBF]); o.set(u, 3); return { bytes: o, bad: [] }; }
    if (enc === "utf16") {
      var w = new Uint8Array(2 + text.length * 2); w[0] = 0xFF; w[1] = 0xFE;
      for (var i = 0; i < text.length; i++) { var c = text.charCodeAt(i); w[2 + i * 2] = c & 255; w[3 + i * 2] = c >> 8; }
      return { bytes: w, bad: [] };
    }
    return { bytes: u, bad: [] };
  }

  // Parse the values part of a line: "a","b c","say ""hi""" -> [a, b c, say "hi"]
  function parseValues(s, delim) {
    var vals = [], i = 0, n = s.length;
    while (true) {
      while (i < n && s[i] === " ") i++;
      if (i < n && s[i] === '"') {
        var v = ""; i++;
        while (true) {
          if (i >= n) return null;                       // unterminated quote
          if (s[i] === '"') { if (s[i + 1] === '"') { v += '"'; i += 2; continue; } i++; break; }
          v += s[i++];
        }
        vals.push({ v: v, q: true });
      } else {
        var j = s.indexOf(delim, i); if (j < 0) j = n;
        vals.push({ v: s.slice(i, j), q: false }); i = j;
      }
      while (i < n && s[i] === " ") i++;
      if (i >= n) break;
      if (s[i] !== delim) return null;
      i++;
    }
    return vals;
  }

  function parse(text) {
    var eol = text.indexOf("\r\n") >= 0 ? "\r\n" : "\n";
    var raw = text.split(eol), delim = ",", section = "Forms", lines = [], count = 0;
    var m = text.match(/Delimiter:(\w+)/i);
    if (m && /^tab$/i.test(m[1])) delim = "\t";
    for (var i = 0; i < raw.length; i++) {
      var t = raw[i];
      if (t === "" || t[0] === ";") {
        if (/^;\s*Constants/i.test(t)) section = "Constants";
        else if (/^;\s*External/i.test(t)) section = "External";
        lines.push({ kind: "raw", text: t }); continue;
      }
      var c = t.indexOf(":");
      // a Localizer ID is one token (number or Form.Component.Property): no spaces, quotes, <, > or =.
      // Anything else (XML, prose) is not a string line: kept exactly as it is.
      var vals = c > 0 && /^[^\s"'<>=]+$/.test(t.slice(0, c)) ? parseValues(t.slice(c + 1), delim) : null;
      if (!vals) { lines.push({ kind: "raw", text: t, unparsed: true }); continue; }
      lines.push({ kind: "entry", id: t.slice(0, c), vals: vals, section: section, line: i + 1 });
      count += vals.length;
    }
    return { lines: lines, eol: eol, delim: delim, count: count };
  }

  // A file that is XML (e.g. a usBIM i18n export with <ROW Value_IT="..."/>) and not a Localizer text export
  function looksLikeXml(text) { var t = String(text || "").replace(/^\uFEFF/, "").trimStart(); return /^<\?xml/i.test(t) || (/^<[A-Za-z!]/.test(t) && /<\/[A-Za-z]/.test(t)); }

  function quote(v) { return '"' + v.replace(/"/g, '""') + '"'; }

  // tr(lineIndex, valueIndex, source) -> string to write, or null to keep source
  function serialize(doc, tr) {
    var out = [];
    doc.lines.forEach(function (L, li) {
      if (L.kind === "raw") { out.push(L.text); return; }
      var parts = L.vals.map(function (o, vi) {
        var t = tr ? tr(li, vi, o.v) : null;
        if (t === null || t === undefined) t = o.v;
        // A value can never span lines in this format: line breaks typed or returned are turned into spaces.
        if (!/[\r\n]/.test(o.v)) t = String(t).replace(/\r\n|\r|\n/g, " ");
        // An unquoted source value that would need quotes after translation is quoted.
        if (!o.q && t !== o.v) return quote(t);
        return (o.q || t !== o.v) ? quote(t) : t;
      });
      out.push(L.id + ":" + parts.join(doc.delim));
    });
    return out.join(doc.eol);
  }

  function count(re, s) { var m = s.match(re); return m ? m.length : 0; }
  function placeholders(s) {
    return (s.match(/%(\d+:)?-?\d*(\.\d+)?[sdfeugnmpx]/gi) || []).map(function (x) { return x.toLowerCase(); }).sort().join("|");
  }

  // Returns a list of short problem descriptions; empty list = OK.
  var TAG = /<\/?[A-Za-z!][^<>]*>/g, ENT = /&(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]{1,7});/gi;
  function tags(s) { return (s.match(TAG) || []).map(function (t) { return t.replace(/\s+/g, " ").toLowerCase(); }).join(""); }
  function visible(s) { return s.replace(TAG, " ").replace(ENT, "\u0001"); }



  // --- Translation memory (TMX), read in the browser in chunks: nothing is uploaded or stored ---
  function xmlUnescape(t) {
    return t.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, function (m, e) {
      var l = e.toLowerCase();
      if (l === "lt") return "<"; if (l === "gt") return ">"; if (l === "quot") return '"'; if (l === "apos") return "'"; if (l === "amp") return "&";
      return String.fromCodePoint(l[1] === "x" ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10));
    });
  }
  // a <seg>: inline codes (bpt, ept, ph, it, ut) hold the native markup, escaped: keep it, drop the TMX wrappers
  function tmxSeg(x) {
    var t = x.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, function (m, c) { return c.replace(/&/g, "&amp;").replace(/</g, "&lt;"); });
    t = t.replace(/<(bpt|ept|ph|it|ut)\b[^>]*\/>/gi, "");
    for (var i = 0; i < 3; i++) t = t.replace(/<(bpt|ept|ph|it|ut|hi|sub)\b[^>]*>([\s\S]*?)<\/\1>/gi, "$2");
    t = t.replace(/<[^>]+>/g, "");
    return xmlUnescape(t);
  }
  // language code in a TMX to the code used in Localizer files
  function tmLang(code) {
    var c = String(code || "").toLowerCase().replace("_", "-");
    if (/^pt-br/.test(c)) return "PTB";
    if (/^pt/.test(c)) return "PT";
    return c.split("-")[0].toUpperCase();
  }
  // Streaming reader: push text chunks, get back translation units {LANG: text}
  function TmxReader() { this.buf = ""; }
  TmxReader.prototype.push = function (chunk, last) {
    this.buf += chunk;
    var out = [], from = 0, end;
    while ((end = this.buf.indexOf("</tu>", from)) >= 0) {
      var start = this.buf.lastIndexOf("<tu", end);
      while (start >= 0 && !/^<tu[\s>]/.test(this.buf.substr(start, 4))) start = this.buf.lastIndexOf("<tu", start - 1);
      if (start >= from) {
        var block = this.buf.slice(start, end), tu = {}, m, re = /<tuv\b([^>]*)>([\s\S]*?)<\/tuv>/gi, n = 0;
        while ((m = re.exec(block))) {
          var lang = (m[1].match(/(?:xml:)?lang\s*=\s*["']([^"']+)["']/i) || [])[1], seg = m[2].match(/<seg\b[^>]*>([\s\S]*?)<\/seg>/i);
          if (lang && seg) { tu[tmLang(lang)] = tmxSeg(seg[1]); n++; }
        }
        if (n > 1) out.push(tu);
      }
      from = end + 5;
    }
    this.buf = last ? "" : this.buf.slice(from);
    return out;
  };
  // looser key, for "similar" matches that a person must check (spacing, & shortcut, letter case)
  function tmNorm(t) { return String(t).replace(/&(?![&#a-z0-9]+;)/gi, "").replace(/\s+/g, " ").trim().toLowerCase(); }


  // --- XML dictionary (Italian -> English to start): recognises XLIFF, TBX and simple XML shapes ---
  // Needs a DOMParser (browser). Returns { kind, pairs: [[it, en], ...] }.
  var IT_NAMES = ["it", "ita", "it-it", "italian", "italiano", "source", "src", "original", "native", "nativo", "sorgente", "from"];
  var EN_NAMES = ["en", "eng", "en-gb", "en-us", "english", "inglese", "target", "tgt", "translation", "translated", "traduzione", "to"];
  function xmlDictPairs(xmlText, DOMParserCtor) {
    var doc = new (DOMParserCtor || DOMParser)().parseFromString(xmlText, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("the file is not valid XML");
    var pairs = [], txt = function (e) { return e ? e.textContent : ""; };
    var langOf = function (e) { return (e.getAttribute("xml:lang") || e.getAttribute("lang") || e.getAttribute("language") || "").toLowerCase(); };
    var isIt = function (l) { return /^it\b|^it-|^ita/.test(l) || IT_NAMES.indexOf(l) >= 0 && /^(it|ita|italian|italiano)/.test(l); };
    var isEn = function (l) { return /^en\b|^en-|^eng/.test(l) || /^(english|inglese)$/.test(l); };
    var byTag = function (root, n) { return Array.prototype.slice.call(root.getElementsByTagName(n)); };
    var kids = function (e) { return Array.prototype.slice.call(e.children || []); };
    var low = function (e) { return (e.localName || e.nodeName).toLowerCase(); };
    // TMX saved as .xml
    if (byTag(doc, "tu").length && byTag(doc, "tuv").length) return { kind: "tmx", pairs: [] };
    // XLIFF 1.x / 2.x
    var units = byTag(doc, "trans-unit").concat(byTag(doc, "unit"));
    if (units.length && byTag(doc, "source").length) {
      var root = doc.documentElement, f = byTag(doc, "file")[0] || root;
      var sl = (f.getAttribute("source-language") || root.getAttribute("srcLang") || "it").toLowerCase();
      var tl = (f.getAttribute("target-language") || root.getAttribute("trgLang") || "en").toLowerCase();
      var flip = isEn(sl) && isIt(tl);
      if ((isIt(sl) && (isEn(tl) || !tl)) || flip) units.forEach(function (u) {
        var s = byTag(u, "source")[0], t = byTag(u, "target")[0];
        if (s && t && txt(t).trim()) pairs.push(flip ? [txt(t), txt(s)] : [txt(s), txt(t)]);
      });
      return { kind: "XLIFF", pairs: pairs };
    }
    // TBX
    var entries = byTag(doc, "termEntry").concat(byTag(doc, "conceptEntry"));
    if (entries.length) {
      entries.forEach(function (te) {
        var it = [], en = [];
        byTag(te, "langSet").concat(byTag(te, "langSec")).forEach(function (ls) { var l = langOf(ls), terms = byTag(ls, "term").map(txt); if (isIt(l)) it = it.concat(terms); else if (isEn(l)) en = en.concat(terms); });
        if (it.length && en.length) it.forEach(function (a) { pairs.push([a, en[0]]); });
      });
      return { kind: "TBX", pairs: pairs };
    }
    // Simple XML: an element holding an Italian and an English value (child elements, lang attributes or attributes)
    var all = byTag(doc, "*");
    for (var i = 0; i < all.length; i++) {
      var e = all[i], it = null, en = null;
      for (var a = 0; a < e.attributes.length; a++) {
        var an = e.attributes[a].name.toLowerCase();
        if (it === null && IT_NAMES.indexOf(an) >= 0) it = e.attributes[a].value;
        else if (en === null && EN_NAMES.indexOf(an) >= 0) en = e.attributes[a].value;
      }
      kids(e).forEach(function (k) {
        if (kids(k).length) return;
        var n = low(k), l = langOf(k);
        if (it === null && (IT_NAMES.indexOf(n) >= 0 || isIt(l))) it = txt(k);
        else if (en === null && (EN_NAMES.indexOf(n) >= 0 || isEn(l))) en = txt(k);
      });
      if (it !== null && en !== null && it.trim() && en.trim()) pairs.push([it, en]);
    }
    return { kind: "XML", pairs: pairs };
  }

  // --- AEC-BIM dictionary: editable text, one entry per line "italian = target", # for comments ---
  var AEC_STARTER = [
    ["parete", "wall"], ["muro", "wall"], ["solaio", "floor slab"], ["trave", "beam"], ["pilastro", "column"], ["fondazione", "foundation"],
    ["plinto", "pad footing"], ["platea", "raft foundation"], ["copertura", "roof"], ["rampa", "ramp"], ["finestra", "window"], ["porta", "door"], ["porta importata", "imported door"],
    ["armatura", "reinforcement"], ["calcestruzzo", "concrete"], ["cemento armato", "reinforced concrete"],
    ["acciaio", "steel"], ["legno", "timber"], ["muratura", "masonry"], ["carico", "load"], ["carichi", "loads"], ["sollecitazione", "internal force"],
    ["verifica sismica", "seismic check"], ["analisi sismica", "seismic analysis"], ["spettro di risposta", "response spectrum"], ["nodo", "node"],
    ["vincolo", "restraint"], ["livello", "level"], ["pianta", "plan"],
    ["prospetto", "elevation view"], ["sezione", "section"], ["computo metrico", "bill of quantities"], ["computo", "bill of quantities | estimate"], ["EP", "PL"],
    ["elenco prezzi", "price list"], ["voce di elenco", "price list item"], ["capitolato", "specifications"], ["preventivo", "estimate"],
    ["impianto", "system"], ["impianto elettrico", "electrical system"], ["impianto idrico", "plumbing system"], ["tubazione", "pipe"],
    ["condotta", "duct"], ["rilievo", "survey"], ["curve di livello", "contour lines"],
    ["modello", "model"], ["progetto", "project"],
    ["cantiere", "construction site"], ["sicurezza", "safety"], ["cronoprogramma", "schedule"], ["stato di avanzamento lavori", "progress report"]
  ];
  // "bill of quantities | estimate": the first is the preferred translation, the others are accepted too
  function dictAlts(v) { return String(v).split("|").map(function (x) { return x.trim(); }).filter(Boolean); }
  // an acronym entry ("EP = PL"): translated as a whole word, case-sensitive
  function isAcroKey(k) { return /^[A-Z][A-Z0-9]{1,6}$/.test(k); }
  function applyAcronyms(map, text) {
    var keys = Object.keys(map || {}).filter(isAcroKey); if (!keys.length) return text;
    var re = new RegExp("(?<![\\p{L}\\p{N}])(" + keys.map(ESC).join("|") + ")(?![\\p{L}\\p{N}])", "gu");
    // only outside HTML tags and entities
    return String(text).replace(/(<[^>]*>|&[a-z#0-9]+;)|([^<&]+|[<&])/gi, function (m, tag, txt) { return tag ? tag : m.replace(re, function (a) { return dictAlts(map[a])[0]; }); });
  }
  function parseDict(text) {
    var out = [], bad = [], seen = {};
    String(text || "").split(/\r?\n/).forEach(function (line, i) {
      var l = line.trim();
      if (!l || l[0] === "#") return;
      var m = l.match(/^(.+?)\s*(?:=|\t|→|->)\s*(.+)$/);
      if (!m || !m[1].trim() || !m[2].trim()) { bad.push(i + 1); return; }
      var k = m[1].trim(), v = m[2].trim();
      out.push({ line: i + 1, it: k, tr: v, dup: !!seen[k.toLowerCase()] });
      seen[k.toLowerCase()] = 1;
    });
    return { entries: out, bad: bad };
  }
  function dictText(map, lang) {
    var keys = Object.keys(map || {}).sort(function (a, b) { return a.localeCompare(b, "it"); });
    return "# AEC-BIM dictionary · Italian = " + lang + "\n# One entry per line. Lines starting with # are notes.\n# Alternatives: computo = bill of quantities | estimate (the first is preferred) · Acronyms: EP = PL\n" + keys.map(function (k) { return k + " = " + map[k]; }).join("\n") + "\n";
  }
  function dictXml(map, lang) {
    var e = function (t) { return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); };
    var l = String(lang).toLowerCase();
    return '<?xml version="1.0" encoding="UTF-8"?>\n<dictionary source="it" target="' + e(l) + '">\n' + Object.keys(map || {}).sort().map(function (k) { return "  <entry><it>" + e(k) + "</it><" + l + ">" + e(map[k]) + "</" + l + "></entry>"; }).join("\n") + "\n</dictionary>\n";
  }
  // terminology check: one regex per dictionary, then "this Italian term needs that translation"
  function dictMatcher(map) {
    var keys = Object.keys(map || {}).filter(function (k) { return k.length >= 3 && !isAcroKey(k); }).sort(function (a, b) { return b.length - a.length; });
    if (!keys.length) return null;
    var re = new RegExp("(?<![\\p{L}\\p{N}])(" + keys.map(ESC).join("|") + ")(?![\\p{L}\\p{N}])", "giu"), low = {};
    keys.forEach(function (k) { low[k.toLowerCase()] = map[k]; });
    return function (src, tgt) {
      var p = [], vs = vis(src), vt = vis(tgt).toLowerCase(), m, done = {};
      re.lastIndex = 0;
      while ((m = re.exec(vs))) {
        var k = m[1].toLowerCase(), want = low[k];
        if (done[k] || !want) continue; done[k] = 1;
        var alts = dictAlts(want);
        if (!alts.some(function (a) { return vt.indexOf(a.toLowerCase()) >= 0; })) p.push("term " + m[1] + " → " + alts.join(" / "));
      }
      return p;
    };
  }

  // --- Add Italian -> English pairs to an XML dictionary, keeping its structure ---
  // The last entry is the model: each new pair is a copy of it with the two texts replaced, inserted right after it
  // with the same indentation. Everything else in the file stays exactly as it was.
  function xmlDictAppend(xmlText, newPairs, DP, XS) {
    var doc = new (DP || DOMParser)().parseFromString(xmlText, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("the file is not valid XML");
    var all = function (r, n) { return Array.prototype.slice.call(r.getElementsByTagName(n)); };
    var langOf = function (e) { return (e.getAttribute("xml:lang") || e.getAttribute("lang") || e.getAttribute("language") || "").toLowerCase(); };
    var isIt = function (l) { return /^it(\b|-)|^ita/.test(l); }, isEn = function (l) { return /^en(\b|-)|^eng/.test(l); };
    var kids = function (e) { return Array.prototype.slice.call(e.children || []); };
    var low = function (e) { return (e.localName || e.nodeName).toLowerCase(); };
    var model = null, set = null, kind = "";
    var units = all(doc, "trans-unit").concat(all(doc, "unit"));
    if (units.length && all(doc, "source").length) {
      kind = "XLIFF";
      for (var i = units.length - 1; i >= 0 && !model; i--) if (all(units[i], "source")[0] && all(units[i], "target")[0]) model = units[i];
      set = function (e, it, en) { all(e, "source")[0].textContent = it; all(e, "target")[0].textContent = en; };
    } else if (all(doc, "termEntry").length || all(doc, "conceptEntry").length) {
      kind = "TBX"; var te = all(doc, "termEntry").concat(all(doc, "conceptEntry")); model = te[te.length - 1];
      set = function (e, it, en) { all(e, "langSet").concat(all(e, "langSec")).forEach(function (ls) { var t = all(ls, "term")[0]; if (!t) return; if (isIt(langOf(ls))) t.textContent = it; else if (isEn(langOf(ls))) t.textContent = en; }); };
    } else {
      kind = "XML";
      var cand = all(doc, "*");
      for (var j = cand.length - 1; j >= 0 && !model; j--) {
        var e = cand[j], how = {};
        for (var a = 0; a < e.attributes.length; a++) { var an = e.attributes[a].name.toLowerCase(); if (!how.ia && IT_NAMES.indexOf(an) >= 0) how.ia = e.attributes[a].name; else if (!how.ea && EN_NAMES.indexOf(an) >= 0) how.ea = e.attributes[a].name; }
        kids(e).forEach(function (k, n) { if (kids(k).length) return; var nm = low(k), l = langOf(k); if (how.ic == null && how.ia == null && (IT_NAMES.indexOf(nm) >= 0 || isIt(l))) how.ic = n; else if (how.ec == null && how.ea == null && (EN_NAMES.indexOf(nm) >= 0 || isEn(l))) how.ec = n; });
        if ((how.ia || how.ic != null) && (how.ea || how.ec != null)) { model = e; set = (function (h) { return function (x, it, en) { if (h.ia) x.setAttribute(h.ia, it); else kids(x)[h.ic].textContent = it; if (h.ea) x.setAttribute(h.ea, en); else kids(x)[h.ec].textContent = en; }; })(how); }
      }
    }
    if (!model) throw new Error("no Italian-English entry to copy the structure from");
    // unique ids, like the existing ones
    var ids = {}, maxN = 0; all(doc, "*").forEach(function (e) { var v = e.getAttribute("id") || e.getAttribute("tuid"); if (v) { ids[v] = 1; var m = /(\d+)\s*$/.exec(v); if (m) maxN = Math.max(maxN, +m[1]); } });
    var nextId = function (old) { var pre = old ? old.replace(/\d+\s*$/, "") : ""; var v; do { v = pre + (++maxN); } while (ids[v]); ids[v] = 1; return v; };
    var ser = new (XS || XMLSerializer)(), rootNs = doc.documentElement.namespaceURI;
    var chunks = newPairs.map(function (p) {
      var c = model.cloneNode(true); set(c, p[0], p[1]);
      if (c.getAttribute("id")) c.setAttribute("id", nextId(c.getAttribute("id")));
      var out = ser.serializeToString(c);
      if (rootNs) out = out.replace(new RegExp(' xmlns="' + rootNs.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + '"'), "");
      return out;
    });
    // where the model ends in the original text: the n-th tag with its name
    var tag = model.nodeName, same = all(doc, tag), nth = same.indexOf(model);
    var tre = new RegExp("<" + tag.replace(/[.:-]/g, "\\$&") + "(?=[\\s/>])", "g"), m2, count = -1, start = -1;
    while ((m2 = tre.exec(xmlText))) { if (++count === nth) { start = m2.index; break; } }
    if (start < 0) throw new Error("could not locate the entries in the file");
    var gt = xmlText.indexOf(">", start), end;
    if (xmlText[gt - 1] === "/") end = gt + 1;
    else {
      var depth = 1, re2 = new RegExp("<(/?)" + tag.replace(/[.:-]/g, "\\$&") + "(?=[\\s/>])[^>]*?(/?)>", "g"); re2.lastIndex = gt + 1; var m3;
      while ((m3 = re2.exec(xmlText))) { if (m3[1]) depth--; else if (!m3[2]) depth++; if (!depth) { end = m3.index + m3[0].length; break; } }
      if (end == null) throw new Error("the last entry is not closed");
    }
    var lineStart = xmlText.lastIndexOf("\n", start) + 1, indent = xmlText.slice(lineStart, start).match(/^[ \t]*/)[0];
    var nl = /\r\n/.test(xmlText) ? "\r\n" : "\n";
    var ins = chunks.map(function (c) { return nl + indent + c.replace(/\r?\n/g, nl); }).join("");
    return { kind: kind, text: xmlText.slice(0, end) + ins + xmlText.slice(end), added: chunks.length };
  }
  // Context Claude gets for ACCA software when the user has not written one
  var ACCA_CONTEXT = "ACCA software S.p.A. (Italy): desktop and cloud programs for the AECO sector. BIM authoring and IFC/openBIM workflows; structural design and analysis (FEM, reinforced concrete, steel, timber and masonry, seismic checks to the Italian NTC and the Eurocodes); MEP, HVAC and plumbing systems; energy performance; quantity take-off, bills of quantities and cost estimating (computo metrico, price lists); construction site safety and planning (4D/5D); topography, GIS and digital twins; the usBIM common data environment. Users are architects, structural and MEP engineers, surveyors, cost estimators and contractors. Use the established technical terminology of the construction industry in the target country and always the same term for the same concept.";
  // --- Localisation rules: what is never translated ---
  // Acronyms always kept as written. Any other ACRONYM in a string is protected too, but the row goes to manual review.
  var ACRONYMS = ["IFC","BCF","IDS","bSDD","MVD","COBie","BIM","GIS","AECO","AEC","CDE","MEP","HVAC","CAD","DXF","DWG","DWF","PDF","XML","JSON","CSV","XLS","XLSX","URL","API","HTML","ACCA","2D","3D","4D","5D","6D","7D","LOD","LOI","OpenBIM","usBIM","GPS","UTM","WGS84","EPSG","NTC","UNI","EN","ISO","DIN","CEI","CEN","ASTM","ANSI","SVN","GUID","RGB","QR","OK","KB","MB","GB","TB","PB","EB","KiB","MiB","GiB","TiB","Kbps","Mbps","Gbps"];
  var UNITS_MULTI = ["kg","g","mg","t","cm","mm","km","dm","m2","m3","m²","m³","cm2","cm3","cm²","cm³","mm2","mm²","dm2","dm3","km2","km²","ha","mq","mc","kN","kNm","daN","kPa","MPa","GPa","Pa","kW","kWh","MW","MWh","Wh","kcal","kJ","MJ","kVA","dB","Hz","kHz","°C","°F","°","rad","lt","ml","mbar","bar"];
  var UNITS_ONE = ["m","l","N","W","V","A","K","s","h"];
  var ESC = function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); };
  var byLen = function (a, b) { return b.length - a.length; };
  var UA = UNITS_MULTI.concat(UNITS_ONE).sort(byLen).map(ESC).join("|");
  var NB = "(?<![A-Za-z0-9À-ɏ_])", NA = "(?![A-Za-z0-9À-ɏ_²³])";
  // compound (kg/m3, W/m²K), after a number (10 m, 2,5kg), inside brackets ([m], (kN)), or a multi-letter unit on its own
  var UNIT_RE = new RegExp(
    NB + "(?:" + UA + ")(?:\\s?[/·*]\\s?(?:" + UA + "))+" + NA +
    "|(?<=\\d\\s?)(?:" + UA + ")" + NA +
    "|(?<=[\\[(])\\s?(?:" + UA + ")\\s?(?=[\\])])" +
    "|" + NB + "(?:" + UNITS_MULTI.filter(function (u) { return u.length > 1 && u !== "ha" && u !== "lt" && u !== "bar" && u !== "rad"; }).sort(byLen).map(ESC).join("|") + ")" + NA, "g");
  var ACR_RE = new RegExp(NB + "(?:" + ACRONYMS.slice().sort(byLen).map(ESC).join("|") + ")(?:[ \\-]?\\d{1,5}(?:[-:]\\d{1,4})*)?" + NA, "g");
  // an unknown ACRONYM: 2-6 capitals, not part of an UPPERCASE PHRASE, not an uppercase word like VIDEO or NOTA
  var CAPS_RE = new RegExp("(?<![A-Z\u00C0-\u00DD]{2,}[\\s\\-]+)" + NB + "[A-Z][A-Z0-9]{1,5}" + NA + "(?![\\s\\-]+[A-Z\u00C0-\u00DD]{2,})", "g");
  function isAcro(m) { return /[A-Z].*[A-Z]|[A-Z]\d|\d[A-Z]/.test(m) && !(m.length >= 4 && (m.match(/[AEIOU]/g) || []).length >= 2); }

  var UNIT_ONLY = new RegExp("^[\\[(]?(?:" + UA + ")(?:\\s?[/\u00B7*]\\s?(?:" + UA + "))*[\\])]?$");
  function vis(s) { return String(s || "").replace(TAG, " ").replace(ENT, " "); }
  function allCaps(s) { var v = vis(s).replace(/[^A-Za-zÀ-ɏ]/g, ""); return v.length > 3 && v === v.toUpperCase(); }
  // Acronyms not in the list: protected, and the row is sent to manual review.
  function unknownAcronyms(s) {
    if (allCaps(s)) return [];
    var v = vis(s).replace(ACR_RE, " ").replace(/%(\d+:)?-?\d*(\.\d+)?[sdfeugnmpx]/gi, " "), out = [];
    (v.match(CAPS_RE) || []).forEach(function (a) { if (isAcro(a) && out.indexOf(a) < 0) out.push(a); });
    return out;
  }
  var EN_W = " the and of to is are be for with this that these those from by on at or not you your will can has have was were it its an as all any each select click enter open save delete error warning please invalid must cannot unable new add remove show hide settings view edit insert close update value name type list number get wall walls floor roof door window beam column slab height width length level model project building export import layer color colour size default options properties help yes file files folder found missing loading loaded failed success successfully would should which when where what there their than then into only also more most other such use used using does do done here now back next finish cancel apply start stop run print preview search find replace copy paste cut undo redo zoom ok after before again always never without within between under over above below up down off out if but so no nor however because while during until since about against both few many much same own very just once three four five first second third last previous following current currently available unavailable active inactive enabled disabled enable disable allow allowed allows required require requires optional unknown general advanced custom customize basic simple full empty left right top bottom center middle side front rear inside outside horizontal vertical end begin pause resume continue exit quit forward return go make made create created creating change changed changes changing modify modified deleted removed added adding saved saving loads processing process processed updating updated uploading upload uploaded download downloading downloaded connect connected connecting connection disconnect sync refresh reload restart install uninstall installed version license licence user users username account sign register registration welcome thank thanks sorry note check checked checking unchecked verify verified test result results report reports sheet sheets page pages views windows title header footer row rows columns cell cells field fields text string strings word words font bold italic underline line lines point points shape shapes object objects element elements item items group groups ungroup category categories property parameter parameters setting preference preferences tool tools toolbar button buttons key keys keyboard shortcut shortcuts drag drop double hold press release move moving rotate rotation mirror offset trim extend split join merge align snap grid axis angle radius diameter thickness depth weight load force stress strain steel concrete timber wood brick masonry foundation foundations footing stair stairs railing ceiling room rooms space spaces site land terrain surface surfaces volume quantity quantities cost costs price prices estimate bill unit units measure measurement survey drawing drawings section sections elevation plan plans detail details schedule task tasks work works job jobs time day days week month year hours minutes seconds today yesterday share shared sharing send sent receive received message messages email attachment attach folders document documents picture pictures image images photo photos colors fill hatch pattern transparency opacity light lights shadow shadows lighting render rendering quality high low medium large small big old recent latest free buy trial expired support feedback contact terms privacy policy agree accept decline reject approve approved pending draft sketch team teams member members role roles permission permissions access denied granted private public owner language translate translation country city street address phone company customer supplier safety health risk risks fire water air heating cooling ventilation pipe pipes duct ducts wire wires electrical energy power solar panel panels green roofing bridge road tunnel railway station network server cloud issue issues bug fixed fix failure crash unexpected occurred try trying retry skip ignore ignored overwrite existing exists already reached limit exceeded maximum minimum total average numbers count blank reset restore confirm sure want need needs see learn how why who whose too wrong correct incorrect match matches matching mismatch conversion convert converted converting format formats extension path source target destination input output read write reading writing printer printing publish published browse browser choose chosen pick selected selection deselect none clear clean lock unlock locked unlocked hidden visible collapse expand maximize minimize fullscreen completed complete progress smart management construction structural architectural engineering engineer architect contractor contract documentation reviewed reviewer comment comments reply mark marked assign assigned assignee closed resolved priority assembly family families beams slabs roofs doors floors stories storey story buildings mesh node nodes edge edges face faces solid curve arc circle rectangle polygon spline ";
  // words Italian software uses as they are (or that exist in both languages): alone they do not prove that a string is English
  var AMB_W = " layer file zoom default password link report browser software hardware server online offline account login logout web email computer mouse display monitor desktop test input output target standard set box tool plugin template cloud viewer render rendering area video audio data date scale note base case camera menu zero solo no come per panel screen design designer manager team budget database backup export import download upload stop start reset offset snap home trial feedback privacy workflow layout in due update ";
  var IT_W = " il lo la le gli un una uno di del della dei delle dello degli che per con non sono nel nella nei nelle al alla ai alle sul sulla da dal dalla dai si ci questo questa questi queste quello quella selezionare seleziona inserire inserisci impossibile errore valore nome tipo elenco salva apri chiudi nuovo nuova aggiungi elimina modifica visualizza impostazioni altezza larghezza lunghezza livello progetto edificio muro parete pareti solaio trave pilastro tetto porta finestra ed o oppure anche come dove quando sempre tutti tutte ogni come più già esporta importa stampa calcola verifica aggiorna copia incolla annulla taglia cerca sostituisci imposta mostra nascondi apri chiudi dati vista ";
  // clearly Italian: an Italian word, an accent, or most words ending in a vowel
  function looksItalian(s) {
    var v = vis(s).replace(/&(?!&)/g, "").toLowerCase();
    if (/[àèéìòù]/.test(v)) return true;
    var w = v.match(/[a-z']{2,}/g) || []; if (!w.length) return false;
    if (w.some(function (x) { return IT_W.indexOf(" " + x.replace(/'.*$/, "") + " ") >= 0; })) return true;
    var long = w.filter(function (x) { return x.length >= 3; });
    return long.length >= 2 && long.filter(function (x) { return /[aeio]$/.test(x); }).length / long.length >= 0.6;
  }
  // Strings written in English in the native file stay in English in every language.
  function isEnglish(s) {
    var v = vis(s).replace(/%(\d+:)?-?\d*(\.\d+)?[sdfeugnmpx]/gi, " ").replace(/&&?/g, "");
    if (/[àèéìòùÀÈÉÌÒÙ]/.test(v)) return false;
    v = v.replace(ACR_RE, " ").replace(UNIT_RE, " "); ACR_RE.lastIndex = 0; UNIT_RE.lastIndex = 0;
    var w = (v.toLowerCase().match(/[a-z']{2,}/g) || []).map(function (x) { return x.replace(/'.*$/, ""); }).filter(Boolean);
    if (!w.length) return false;
    var en = 0, it = 0, cons = 0, amb = 0;
    w.forEach(function (x) {
      if (AMB_W.indexOf(" " + x + " ") >= 0) amb++;
      else { if (EN_W.indexOf(" " + x + " ") >= 0) en++; if (IT_W.indexOf(" " + x + " ") >= 0) it++; }
      if (/[^aeiou]$/.test(x)) cons++;
    });
    if (/\b\w+'\w/.test(v.toLowerCase()) && /\b(l|un|dell|all|nell|sull|dall|c|d|quest)'/i.test(v)) it++;
    if (/\b\w+'(s|t|re|ll|ve|d)\b/i.test(v)) en++;
    if (it) return false;
    if (w.length <= 2) return en >= 1 && en + amb === w.length;
    if (en >= 2 && (en + amb) / w.length >= 0.75) return true;
    return en >= 2 && en / w.length >= 0.25 && cons / w.length >= 0.4;
  }
  // Rows that are copied untouched to every language. Returns the reason, or "".
  function rule(s) {
    var t = String(s || "").trim();
    if (!t) return "";
    // universal UI words, with or without & shortcut: never translated, never checked
    if (/^(?:&?o&?k|&?ok&?)[.!]?$/i.test(t)) return "universal (OK)";
    if (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(t) && t.length >= 3 && t !== t.toUpperCase() && (/[a-z][A-Z]/.test(t) || /_/.test(t) || /^[A-Z]{2,}[a-z]/.test(t)) && !/^[A-Z][a-z]+$/.test(t)) return "code identifier";
    if (UNIT_ONLY.test(t)) return "unit of measurement";
    var rest = vis(t).replace(ACR_RE, " ").replace(UNIT_RE, " ");
    if (!/[A-Za-zÀ-ɏ]/.test(rest)) {
      if (ACR_RE.test(vis(t))) { ACR_RE.lastIndex = 0; return "acronym"; }
      ACR_RE.lastIndex = 0;
      if (/[A-Za-z°²³]/.test(t)) return "unit of measurement";
      return "";
    }
    if (isEnglish(t)) return "English in the source";
    return "";
  }
  // Quotes: the translation must hold exactly as many " as the native string, never more.
  var QCHAR = /&quot;|["“”„«»]/gi;
  function quoteCount(s) { return (String(s || "").replace(TAG, " ").match(QCHAR) || []).length; }
  function fixQuotes(src, tgt) {
    var n = quoteCount(src), parts = [], seg, last = 0, m;
    TAG.lastIndex = 0;
    while ((m = TAG.exec(tgt))) { parts.push({ t: tgt.slice(last, m.index) }, { tag: m[0] }); last = m.index + m[0].length; }
    parts.push({ t: tgt.slice(last) });
    var vs = String(src).replace(TAG, " "), useEnt = /&quot;/i.test(vs) && !/"/.test(vs), keepCurly = /[“”„«»]/.test(vs);
    var found = [];
    parts.forEach(function (p, pi) { if (p.tag !== undefined) return; var r = new RegExp(QCHAR.source, "gi"), q; while ((q = r.exec(p.t))) found.push({ pi: pi, i: q.index, s: q[0] }); });
    if (found.length > n) {
      // drop the extra ones: first quote styles the source does not use, then from the end
      var fancy = found.filter(function (q) { return !keepCurly && /[“”„«»]/.test(q.s); });
      var plain = found.filter(function (q) { return fancy.indexOf(q) < 0; });
      // quotes wrapped around the whole string by the translator go first
      var flat = parts.map(function (p) { return p.tag !== undefined ? "" : p.t; });
      var before = function (q) { return flat.slice(0, q.pi).join("") + flat[q.pi].slice(0, q.i); };
      var after = function (q) { return flat[q.pi].slice(q.i + q.s.length) + flat.slice(q.pi + 1).join(""); };
      var sv = vs.trim(), edge = found.filter(function (q) {
        return (!/^["\u201C\u201D\u201E\u00AB]|^&quot;/i.test(sv) && !before(q).trim()) || (!/["\u201C\u201D\u00BB]$|&quot;$/i.test(sv) && !after(q).replace(/[.:!?\u2026]+$/, "").trim());
      });
      var rest2 = plain.filter(function (q) { return edge.indexOf(q) < 0; });
      var drop = fancy.concat(edge.filter(function (q) { return fancy.indexOf(q) < 0; }), rest2.reverse()).slice(0, found.length - n);
      drop.sort(function (a, b) { return b.pi - a.pi || b.i - a.i; }).forEach(function (q) {
        var t = parts[q.pi].t, a = q.i, b = q.i + q.s.length;
        if (q.s === "«" && t[b] === " ") b++;
        if (q.s === "»" && t[a - 1] === " ") a--;
        parts[q.pi].t = t.slice(0, a) + t.slice(b);
      });
    }
    if (!keepCurly) parts.forEach(function (p) { if (p.tag === undefined) p.t = p.t.replace(/«\s?/g, "“").replace(/\s?»/g, "”").replace(/&quot;|["“”„]/gi, useEnt ? "&quot;" : '"'); });
    return parts.map(function (p) { return p.tag !== undefined ? p.tag : p.t; }).join("").replace(/ {2,}/g, function (x) { return / {2}/.test(src) ? x : " "; });
  }

  function ruleIssues(src, tgt, keep) {
    // terms in the Exceptions box are approved: never sent to review
    var ok = String(keep || "").split(",").map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
    var p = [], qs = quoteCount(src), qt = quoteCount(tgt);
    if (qs !== qt) p.push("quotes " + qt + " instead of " + qs);
    var known = function (s) { return (vis(s).match(ACR_RE) || []).sort().join(","); };
    if (known(src) !== known(tgt)) p.push("acronyms changed");
    var us = (vis(src).match(UNIT_RE) || []).length, ut = (vis(tgt).match(UNIT_RE) || []).length;
    if (us !== ut) p.push("units changed");
    unknownAcronyms(src).forEach(function (a) { if (ok.indexOf(a.toLowerCase()) < 0) p.push("acronym " + a + ": review"); });
    return p;
  }
  function check(src, tgt, keep) {
    var p = [];
    String(keep || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (term) {
      if (src.split(term).length !== tgt.split(term).length && p.indexOf("kept terms") < 0) p.push("kept terms");
    });
    if (src.trim() && !tgt.trim()) p.push("empty");
    if (tags(src) !== tags(tgt)) p.push("HTML tags");
    if (count(ENT, src) !== count(ENT, tgt)) p.push("HTML entities");
    var vs = visible(src), vt = visible(tgt);
    if (placeholders(vs) !== placeholders(vt)) p.push("placeholders %");
    var a1 = count(/&(?!&)/g, vs.replace(/&&/g, "")), a2 = count(/&(?!&)/g, vt.replace(/&&/g, ""));
    if (a1 !== a2) p.push("& shortcut");
    if (count(/&&/g, vs) !== count(/&&/g, vt)) p.push("&&");
    src = vs; tgt = vt;
    if (count(/\n|#13|\\n/g, src) !== count(/\n|#13|\\n/g, tgt)) p.push("line breaks");
    if (/^\s/.test(src) !== /^\s/.test(tgt) || /\s$/.test(src) !== /\s$/.test(tgt)) p.push("edge spaces");
    if (/[:.!?…]$/.test(src.trim()) && src.trim().slice(-1) !== tgt.trim().slice(-1)) p.push("end punctuation");
    p.push.apply(p, ruleIssues(arguments[0], arguments[1], keep));
    return p;
  }

  // Name without the language part: "ACCA_GM.EN.txt" -> "ACCA_GM"
  function baseName(name) {
    var b = name.replace(/\.txt$/i, "");
    var m = b.match(/^(.*)\.([A-Za-z]{2,3}|ntv)$/);
    return m ? m[1] : b;
  }

  // Minimal ZIP (stored, no compression)
  var CRC = (function () { var t = [], c; for (var n = 0; n < 256; n++) { c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(files) {
    var enc = new TextEncoder(), chunks = [], central = [], off = 0;
    function u16(v) { return [v & 255, (v >> 8) & 255]; }
    function u32(v) { return [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255]; }
    files.forEach(function (f) {
      var nm = enc.encode(f.name), crc = crc32(f.bytes), sz = f.bytes.length;
      var head = [].concat(u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0x21), u32(crc), u32(sz), u32(sz), u16(nm.length), u16(0));
      chunks.push(new Uint8Array(head), nm, f.bytes);
      central.push([].concat(u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0x21), u32(crc), u32(sz), u32(sz),
        u16(nm.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(off)), nm);
      off += head.length + nm.length + sz;
    });
    var cdStart = off, cdSize = 0;
    central.forEach(function (c, i) { var a = i % 2 ? c : new Uint8Array(c); chunks.push(a); cdSize += a.length; });
    chunks.push(new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(cdSize), u32(cdStart), u16(0))));
    var total = chunks.reduce(function (s, c) { return s + c.length; }, 0), out = new Uint8Array(total), p = 0;
    chunks.forEach(function (c) { out.set(c, p); p += c.length; });
    return out;
  }

  // Prompt shared by the browser (Claude artifact) and the Vercel function.
  function buildPrompt(job) {
    var src = {};
    job.items.forEach(function (it) { src[it.k] = it.text; });
    return [
      "You translate the user interface strings of a Windows desktop program (Delphi, Korzh Localizer).",
      "Source language: Italian. Target language: " + job.langName + " (" + job.lang + ").",
      "About the program and its users: " + (job.context || ACCA_CONTEXT),
      job.glossary && job.glossary.length ? "Approved terminology from the team's translation memory (Italian = " + job.langName + "), use it whenever these terms appear:\n" + job.glossary.map(function (g) { return "- " + g[0] + " = " + g[1]; }).join("\n") : "",
      job.keep ? "Never translate these terms, copy them exactly: " + job.keep : "",
      "Rules:",
      "- Translate the meaning for a software UI: short, natural, the usual wording of " + job.langName + " software (menus, buttons, messages).",
      "- Strings may contain HTML: keep every tag, attribute and entity (e.g. <br>, <B>, &quot;) exactly as written and in the same order. Translate, and improve where clumsy, only the visible text between the tags.",
      "- Keep every & accelerator (exactly one per string if the source has one), && pairs, % placeholders such as %s %d %0:s, line breaks, leading/trailing spaces and final punctuation (: ... !).",
      "- Product, company and brand names stay as they are (e.g. ACCA SOFTWARE, Google Maps).",
      "- Keep length close to the Italian; buttons and labels have little room.",
      "- Never add quote marks: a translation has exactly as many \" as its source (count them). No quotes around the whole string, no explanations.",
      "- Never translate acronyms (IFC, BCF, IDS, BIM, GIS, CDE, MEP, DXF, PDF...) or units of measurement (kg, m, m2, m3, kN, kPa, °C...): copy them exactly.",
      "- Strings already written in English and code identifiers (e.g. WODDlgAddFavorites) are copied unchanged.",
      "Return ONLY a JSON object with the same keys and the translated strings as values.",
      "Strings:",
      JSON.stringify(src)
    ].filter(Boolean).join("\n");
  }

  function parseReply(text) {
    if (text && typeof text === "object") return text;
    var s = String(text || ""), a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a < 0 || b <= a) throw new Error("No JSON in the answer");
    return JSON.parse(s.slice(a, b + 1));
  }

  // --- Machine translation helpers (Google) ---
  // Hide what a translator must not touch: % placeholders, &&, line breaks, the & shortcut, edge spaces.
  function protect(s, keep) {
    var tok = [], acc = "";
    var lead = s.match(/^\s*/)[0], trail = s.slice(lead.length).match(/\s*$/)[0];
    var t = s.slice(lead.length, s.length - trail.length);
    var terms = String(keep || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean)
      .sort(function (a, b) { return b.length - a.length; })
      .map(function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); });
    var re = "<\\/?[A-Za-z!][^<>]*>|&(?:#\\d+|#x[0-9a-f]+|[a-z][a-z0-9]{1,7});|%(\\d+:)?-?\\d*(\\.\\d+)?[sdfeugnmpx]|&&|\\r?\\n|#13#10|\\\\n";
    if (terms.length) re = "\\b(?:" + terms.join("|") + ")\\b|" + re;
    var put = function (m) { tok.push(m); return "{" + (tok.length - 1) + "}"; };
    t = t.replace(new RegExp(re, "gi"), put);
    // never translated: acronyms (case-sensitive), unknown ACRONYMS (sent to review) and units of measurement
    t = t.replace(ACR_RE, put).replace(UNIT_RE, put);
    if (!allCaps(s)) t = t.replace(CAPS_RE, function (m) { return isAcro(m) ? put(m) : m; });
    var am = t.match(/&(?=[^\s{])/);
    if (am) { acc = t[am.index + 1]; t = t.slice(0, am.index) + t.slice(am.index + 1); }
    return { t: t, tok: tok, acc: acc, lead: lead, trail: trail };
  }

  function restore(t, p) {
    t = String(t || "").trim().replace(/\{\s*(\d+)\s*\}/g, "{$1}");
    if (p.acc) {
      // Search only outside {n} marks, so the shortcut never lands on a protected term.
      var plain = t.replace(/\{\d+\}/g, function (m) { return Array(m.length + 1).join("\u0000"); });
      var low = plain.toLowerCase(), c = p.acc.toLowerCase(), at = -1, re = /(^|[\s(\-\u0000])([^\s\u0000])/g, m;
      while ((m = re.exec(plain))) { if (m[2].toLowerCase() === c) { at = m.index + m[1].length; break; } }
      if (at < 0) at = low.indexOf(c);
      if (at < 0) { var f = plain.search(/[A-Za-zÀ-ÿ0-9]/); at = f; }
      if (at >= 0) t = t.slice(0, at) + "&" + t.slice(at);
    }
    t = t.replace(/\{(\d+)\}/g, function (m, n) { return p.tok[+n] !== undefined ? p.tok[+n] : m; });
    return p.lead + t + p.trail;
  }

  // Free Google endpoint (unofficial, no key). Translates several lines per request.
  async function googleTranslate(texts, tl, fetchFn) {
    fetchFn = fetchFn || fetch;
    var out = new Array(texts.length), groups = [], cur = [], len = 0;
    texts.forEach(function (t, i) {
      var l = encodeURIComponent(t).length + 3;
      if (cur.length && (len + l > 1800 || cur.length >= 40)) { groups.push(cur); cur = []; len = 0; }
      cur.push(i); len += l;
    });
    if (cur.length) groups.push(cur);
    var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    // one request, retried on network errors and "too many requests" with growing pauses
    async function one(q) {
      var url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=it&tl=" + encodeURIComponent(tl) + "&dt=t&q=" + encodeURIComponent(q);
      for (var a = 0; ; a++) {
        var r, err = null;
        try { r = await fetchFn(url); } catch (e) { if (e && e.name === "AbortError") throw e; err = e; }
        if (r && r.ok) { var d = await r.json(); return (d[0] || []).map(function (seg) { return seg[0] || ""; }).join(""); }
        var retry = err || (r && (r.status === 429 || r.status >= 500));
        if (!retry || a >= 3) throw err || new Error("Google Translate answered " + r.status + (r.status === 429 ? " (too many requests, wait a minute)" : ""));
        await wait(800 * Math.pow(2, a) + Math.random() * 300);
      }
    }
    async function group(idx) {
      var res = (await one(idx.map(function (i) { return texts[i]; }).join("\n"))).split("\n");
      if (res.length === idx.length) idx.forEach(function (i, k) { out[i] = res[k]; });
      else for (var k = 0; k < idx.length; k++) out[idx[k]] = await one(texts[idx[k]]);
    }
    // up to 4 requests at the same time: much faster on large files, still gentle with Google
    var next = 0, PAR = Math.min(4, groups.length);
    async function worker() { while (next < groups.length) await group(groups[next++]); }
    var ws = []; for (var w = 0; w < PAR; w++) ws.push(worker());
    await Promise.all(ws);
    return out;
  }

  // --- Structure guarantee: the output must mirror the input line for line ---
  function verifyStructure(srcText, outText) {
    var a = parse(srcText), b = parse(outText), p = [];
    if (a.eol !== b.eol) p.push("line endings differ");
    if (a.lines.length !== b.lines.length) { p.push("line count " + b.lines.length + " instead of " + a.lines.length); return p; }
    for (var i = 0; i < a.lines.length && p.length < 10; i++) {
      var x = a.lines[i], y = b.lines[i], n = "line " + (i + 1) + ": ";
      if (x.kind !== y.kind) { p.push(n + "kind changed"); continue; }
      if (x.kind === "raw") { if (x.text !== y.text) p.push(n + "changed"); continue; }
      if (x.id !== y.id) p.push(n + "ID " + y.id + " instead of " + x.id);
      if (x.vals.length !== y.vals.length) p.push(n + y.vals.length + " values instead of " + x.vals.length);
    }
    return p;
  }

  // --- Translation plan: split, protect, de-duplicate; then rebuild ---
  var BLOCK = /<\/?(?:br|p|div|li|ul|ol|table|tr|td|th|h[1-6]|font|center|hr|body|html)\b[^<>]*>/gi;
  var QUOTES = /["\u201C\u201D\u201E\u00AB\u00BB]/g;

  function hasWords(s) { return /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]{2,}/.test(s.replace(TAG, " ").replace(ENT, " ").replace(/%\S/g, " ")); }

  // Google refuses very long requests: text longer than ~900 characters is cut after a sentence (or a space),
  // each piece is translated on its own and the pieces are joined back in the same order.
  var LONG = 900;
  function splitLong(t) {
    if (t.length <= LONG) return [t];
    var out = [], rest = t;
    while (rest.length > LONG) {
      var cut = -1, re = /[.!?;:](?:\s+)/g, m;
      while ((m = re.exec(rest)) && m.index + m[0].length <= LONG) cut = m.index + m[0].length;
      if (cut < LONG * 0.3) { var sp = rest.lastIndexOf(" ", LONG); cut = sp > LONG * 0.3 ? sp + 1 : LONG; }
      // never cut inside a tag or an entity
      var lt = rest.lastIndexOf("<", cut), gt = rest.lastIndexOf(">", cut);
      if (lt > gt) cut = lt;
      var amp = rest.lastIndexOf("&", cut); if (amp > cut - 10 && rest.slice(amp, cut).indexOf(";") < 0 && /^&[#a-z0-9]+;/i.test(rest.slice(amp, amp + 12))) cut = amp;
      if (cut <= 0) cut = LONG;
      out.push(rest.slice(0, cut)); rest = rest.slice(cut);
    }
    if (rest) out.push(rest);
    return out;
  }
  function splitBlocks(s) {
    var parts = [], last = 0, m;
    BLOCK.lastIndex = 0;
    while ((m = BLOCK.exec(s))) {
      if (m.index > last) parts.push({ text: s.slice(last, m.index) });
      parts.push({ tag: m[0] });
      last = m.index + m[0].length;
    }
    if (last < s.length) parts.push({ text: s.slice(last) });
    return parts;
  }

  // Small fixes Google often needs: ellipsis, final colon, first-letter case, double spaces.
  function autofix(src, tgt) {
    var vs = src.replace(TAG, "").trim(), vt = tgt.replace(TAG, "").trim();
    if (/\.\.\.$/.test(vs) && /\u2026$/.test(vt)) tgt = tgt.replace(/\u2026(\s*(<[^<>]*>\s*)*)$/, "...$1");
    if (/\u2026$/.test(vs) && /\.\.\.$/.test(vt)) tgt = tgt.replace(/\.\.\.(\s*(<[^<>]*>\s*)*)$/, "\u2026$1");
    if (/:$/.test(vs) && /[^:.!?\s]$/.test(vt)) tgt = tgt.replace(/(\s*(<[^<>]*>\s*)*)$/, ":$1");
    var fs = vs.replace(/^[^A-Za-z\u00C0-\u024F]+/, "")[0], ft = vt.replace(/^[^A-Za-z\u00C0-\u024F]+/, "")[0];
    if (fs && ft && vs !== vs.toUpperCase()) {
      var want = fs === fs.toUpperCase() ? ft.toUpperCase() : ft.toLowerCase();
      if (want !== ft) {
        // first visible letter, skipping tags
        var masked = tgt.replace(TAG, function (m) { return Array(m.length + 1).join("\u0000"); });
        var i = masked.indexOf(ft);
        if (i >= 0) tgt = tgt.slice(0, i) + want + tgt.slice(i + 1);
      }
    }
    // Same quote style as the source: plain " in, plain " out.
    if (/"/.test(src.replace(TAG, "")) && !/[\u201C\u201D\u201E\u00AB\u00BB]/.test(src)) {
      tgt = tgt.replace(TAG, function (m) { return m.replace(/"/g, "\u0000"); })
               .replace(/[\u201C\u201D\u201E]|\u00AB\s?|\s?\u00BB/g, '"').replace(/\u0000/g, '"');
    }
    if (!/ {2}/.test(src)) tgt = tgt.replace(/([^ ]) {2,}(?=[^ ])/g, "$1 ");
    return tgt;
  }

  function buildPlan(texts, keep) {
    var lines = [], uniq = {}, units = [];
    texts.forEach(function (src, i) {
      if (uniq[src] !== undefined) { units[uniq[src]].idx.push(i); return; }
      var u = { src: src, idx: [i], parts: [] };
      uniq[src] = units.length; units.push(u);
      if (!hasWords(src)) { u.fixed = src; return; }
      var pieces = [];
      splitBlocks(src).forEach(function (part) { if (part.tag) pieces.push(part); else splitLong(part.text).forEach(function (t) { pieces.push({ text: t }); }); });
      pieces.forEach(function (part) {
        if (part.tag) { u.parts.push({ lit: part.tag }); return; }
        var t = part.text, lead = t.match(/^\s*/)[0], trail = t.slice(lead.length).match(/\s*$/)[0], core = t.slice(lead.length, t.length - trail.length);
        if (!hasWords(core)) { u.parts.push({ lit: t }); return; }
        var q = /&quot;/i.test(core);
        var pr = protect(q ? core.replace(/&quot;/gi, '"') : core, keep);
        if (!hasWords(pr.t.replace(/\{\d+\}/g, " "))) { u.parts.push({ lit: t }); return; }   // only protected terms: copy
        u.parts.push({ lead: lead, trail: trail, p: pr, q: q, line: lines.push(pr.t) - 1 });
      });
    });
    return {
      lines: lines,
      assemble: function (out) {
        var res = new Array(texts.length);
        units.forEach(function (u) {
          var r = u.fixed;
          if (r === undefined) {
            var ok = true;
            r = u.parts.map(function (pt) {
              if (pt.lit !== undefined) return pt.lit;
              var o = out[pt.line];
              if (!o || !String(o).trim()) { ok = false; return ""; }
              var t = restore(o, pt.p);
              if (pt.q) t = t.replace(QUOTES, "&quot;");
              return pt.lead + t + pt.trail;
            }).join("");
            r = ok ? fixQuotes(u.src, autofix(u.src, r)) : undefined;
          }
          u.idx.forEach(function (i) { res[i] = r; });
        });
        return res;
      }
    };
  }

  async function googleTranslateAll(texts, tl, keep, fetchFn) {
    var plan = buildPlan(texts, keep);
    var out = plan.lines.length ? await googleTranslate(plan.lines, tl, fetchFn) : [];
    return plan.assemble(out);
  }

  // --- File analysis for the data sheet ---
  function analyze(doc) {
    var r = { lines: doc.lines.length, entries: 0, strings: 0, lists: 0, listItems: 0, empty: 0, chars: 0, words: 0,
              html: 0, placeholders: 0, shortcuts: 0, unique: 0, sections: {}, header: "", unparsed: 0, longest: 0 };
    var seen = {};
    doc.lines.forEach(function (L) {
      if (L.kind === "raw") { if (L.unparsed) r.unparsed++; if (!r.header && /^;\s*Format/i.test(L.text)) r.header = L.text.replace(/^;\s*/, ""); return; }
      r.entries++;
      if (L.vals.length > 1) { r.lists++; r.listItems += L.vals.length; }
      L.vals.forEach(function (o) {
        var v = o.v; r.strings++;
        r.sections[L.section] = (r.sections[L.section] || 0) + 1;
        if (!v.trim()) { r.empty++; return; }
        var vis = v.replace(TAG, " ").replace(ENT, " ");
        r.chars += v.length; r.longest = Math.max(r.longest, v.length);
        r.words += (vis.match(/[A-Za-z\u00C0-\u024F0-9][\w\u00C0-\u024F'\u2019-]*/g) || []).length;
        if (TAG.test(v)) r.html++; TAG.lastIndex = 0;
        if (/%(\d+:)?-?\d*(\.\d+)?[sdfeugnmpx]/i.test(vis)) r.placeholders++;
        if (/&(?!&)\S/.test(vis.replace(/&&/g, ""))) r.shortcuts++;
        if (!seen[v]) { seen[v] = 1; r.unique++; }
      });
    });
    r.duplicates = r.strings - r.empty - r.unique;
    return r;
  }

  function fmtMs(ms) {
    if (ms == null) return "\u2014";
    if (ms < 1000) return Math.round(ms) + " ms";
    var s = ms / 1000; if (s < 60) return s.toFixed(1) + " s";
    var m = Math.floor(s / 60); return m + " min " + Math.round(s - m * 60) + " s";
  }

  var api = { analyze: analyze, fmtMs: fmtMs, verifyStructure: verifyStructure, buildPlan: buildPlan, googleTranslateAll: googleTranslateAll, autofix: autofix, protect: protect, restore: restore, googleTranslate: googleTranslate, buildPrompt: buildPrompt, looksLikeXml: looksLikeXml, TmxReader: TmxReader, xmlDictPairs: xmlDictPairs, xmlDictAppend: xmlDictAppend, AEC_STARTER: AEC_STARTER, parseDict: parseDict, dictText: dictText, dictXml: dictXml, dictMatcher: dictMatcher, dictAlts: dictAlts, isAcroKey: isAcroKey, applyAcronyms: applyAcronyms, tmLang: tmLang, tmNorm: tmNorm, tmxSeg: tmxSeg, ACCA_CONTEXT: ACCA_CONTEXT, rule: rule, RULEV: 4, isLoan: function (w) { return AMB_W.indexOf(" " + String(w).toLowerCase() + " ") >= 0; }, fixQuotes: fixQuotes, quoteCount: quoteCount, unknownAcronyms: unknownAcronyms, isEnglish: isEnglish, looksItalian: looksItalian, ACRONYMS: ACRONYMS, parseReply: parseReply, decode: decode, encode: encode, parse: parse, serialize: serialize, check: check, baseName: baseName, zip: zip, quote: quote };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.LocCore = api;
})(typeof self !== "undefined" ? self : this);
