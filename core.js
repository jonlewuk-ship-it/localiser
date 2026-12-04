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
      var vals = c > 0 ? parseValues(t.slice(c + 1), delim) : null;
      if (!vals) { lines.push({ kind: "raw", text: t, unparsed: true }); continue; }
      lines.push({ kind: "entry", id: t.slice(0, c), vals: vals, section: section, line: i + 1 });
      count += vals.length;
    }
    return { lines: lines, eol: eol, delim: delim, count: count };
  }

  function quote(v) { return '"' + v.replace(/"/g, '""') + '"'; }

  // tr(lineIndex, valueIndex, source) -> string to write, or null to keep source
  function serialize(doc, tr) {
    var out = [];
    doc.lines.forEach(function (L, li) {
      if (L.kind === "raw") { out.push(L.text); return; }
      var parts = L.vals.map(function (o, vi) {
        var t = tr ? tr(li, vi, o.v) : null;
        if (t === null || t === undefined) t = o.v;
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
    if (tgt.indexOf('"') >= 0 && src.indexOf('"') < 0) p.push("new quote mark");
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
      job.context ? "About the program and its users: " + job.context : "",
      job.keep ? "Never translate these terms, copy them exactly: " + job.keep : "",
      "Rules:",
      "- Translate the meaning for a software UI: short, natural, the usual wording of " + job.langName + " software (menus, buttons, messages).",
      "- Strings may contain HTML: keep every tag, attribute and entity (e.g. <br>, <B>, &quot;) exactly as written and in the same order. Translate, and improve where clumsy, only the visible text between the tags.",
      "- Keep every & accelerator (exactly one per string if the source has one), && pairs, % placeholders such as %s %d %0:s, line breaks, leading/trailing spaces and final punctuation (: ... !).",
      "- Product, company and brand names stay as they are (e.g. ACCA SOFTWARE, Google Maps).",
      "- Keep length close to the Italian; buttons and labels have little room.",
      "- Do not add quotes or explanations.",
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
    t = t.replace(new RegExp(re, "gi"), function (m) { tok.push(m); return "{" + (tok.length - 1) + "}"; });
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
    async function one(q) {
      var url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=it&tl=" + encodeURIComponent(tl) + "&dt=t&q=" + encodeURIComponent(q);
      var r = await fetchFn(url);
      if (!r.ok) throw new Error("Google Translate answered " + r.status + (r.status === 429 ? " (too many requests, wait a minute)" : ""));
      var d = await r.json();
      return (d[0] || []).map(function (seg) { return seg[0] || ""; }).join("");
    }
    for (var g = 0; g < groups.length; g++) {
      var idx = groups[g];
      var res = (await one(idx.map(function (i) { return texts[i]; }).join("\n"))).split("\n");
      if (res.length === idx.length) idx.forEach(function (i, k) { out[i] = res[k]; });
      else for (var k = 0; k < idx.length; k++) out[idx[k]] = await one(texts[idx[k]]);
    }
    return out;
  }

  var api = { protect: protect, restore: restore, googleTranslate: googleTranslate, buildPrompt: buildPrompt, parseReply: parseReply, decode: decode, encode: encode, parse: parse, serialize: serialize, check: check, baseName: baseName, zip: zip, quote: quote };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.LocCore = api;
})(typeof self !== "undefined" ? self : this);
