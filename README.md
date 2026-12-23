# ACCA Translator

Translation and localisation of ACCA AECO, BIM, GIS and AI-driven tools for the International Teams.

*International Teams · AECO · BIM · GIS · AI localisation* (formerly Localiser Translator)

Translate the **native Italian strings** exported by Korzh Localizer into other languages (English, Portuguese, French, German, Spanish, or any language you add) and get back `.txt` files in the same format, ready to import into Localizer.

## How it works

1. **Load** the native `.txt` exported from Localizer. The page reads the Localizer format:
   ```
   ;Format:Numbers;Delimiter:Comma
   1:"ACCA Google Maps Importer"
   6:"Vista mappa","Vista satellite","Vista ibrida","Vista rilievo"
   ;Constants
   ;External
   ```
2. **Pick languages** and describe the program (context). List terms that must never be translated.
3. **Translate** with **Google Translate**, free and with no key. Each user's own browser calls Google directly; there is no server and nothing billed to you. Before sending, the page hides `&` shortcuts, `%s` placeholders, `&&`, line breaks and the "Never translate" terms behind `{0}` marks, then puts them back.
   - **Claude** (optional, never the default): each person uses their own account. On the website they paste their own Anthropic API key, which stays in their browser and is billed to them; inside Claude it uses their Claude sign-in.
   - **By hand** (always works): *Copy strings* → paste into translate.google.com → paste the result back → *Apply*. Lines are matched one by one.
4. **Review**: each row shows the source text, the translation (the box grows to show it all) and automatic checks: HTML tags and entities, `&` shortcuts, `%` placeholders, line breaks, edge spaces, end punctuation and "Never translate" terms. The **To verify** filter lists rows with issues or manual edits. Press **Confirm as is**, or edit the text and press **Confirm translation**. Tick *Keep* to leave a string untranslated.

   **HTML strings**: tags, attributes and entities (`<font …>`, `<br>`, `&quot;`) are never sent for translation; only the visible text between them is translated, then the structure is rebuilt exactly.
5. **Download** one `.txt` per language (named after your file, e.g. `MyProgram.PT.txt`) or all of them in a `.zip`.

**How Google is used**
- HTML strings are split at block tags (`<br>`, `<p>`, `<font>`, …): those tags never reach Google. Inline tags (`<B>`, `<i>`) and terms you list are hidden behind `{0}` marks.
- `&quot;` is sent as a real quote and turned back into `&quot;` afterwards.
- Identical strings are translated once and reused, so the wording is consistent.
- Afterwards the page matches `...`/`…`, a final `:`, quote style (`"` vs `“ ”`/`« »`) and the case of the first letter to the source.

**Structure guarantee**: before any download the output is read back and compared with the input: same number of lines, same `;` lines, same IDs in the same order, same number of items per line, same line endings. If anything differs, the download is blocked. Line breaks can't be typed into a translation and are removed if a translator returns one.

What is written back unchanged: lines starting with `;`, IDs, line order, list items (`6:"a","b"`), quoting (`"` doubled as `""`), line endings (CRLF) and the encoding of the source file (ANSI by default; UTF-8 can be chosen). Only the text inside the quotes changes.

## Interface

- **Animated intro** (about 6 seconds): 27+ language codes flip and rotate on a 3D sphere, break into particles that bond into the ACCA logo (`acca-logo.png`, transparent background), which holds for 3 seconds. Click or press a key to skip; off for people who turn off animations.
- **Team sign-in, no account**: name + international team (EN TEAM, PTB TEAM, ES TEAM, DE TEAM, FR TEAM). The team's language becomes the output language. A file already open at sign-in is logged under the new user.
- **Start from scratch** (Load step): removes the file, translations, confirmations, fields and telemetry; user and log stay. Two clicks to confirm. Switch user from the chip at the top right.
- **Three pages** with animated transitions: **Translator** (Load → Translate → Review → Export, with a softly glowing step rail), **Summary**, **Log**.
- **Glass interface**: frosted panels with yellow borders over a slowly drifting light field; dark or light theme (follows the device).
- **Mission telemetry** while translating: T+ clock, strings done, speed (strings/s), current stage, a SpaceX-style tick-marked stage line (Ignition → each language → Verify) with a light sweep, and a **live term feed** where each Italian term and its translation appear as the translation decodes letter by letter.
- **Preview** after each run: original and translated strings side by side, translated ones outlined in green.
- **Review**: translations have a green outline; rows to verify are orange until confirmed.
- **Summary**: statistics per user and per international team (strings, files, exports, time, edits, confirmations, speed), with filters for team, user and period; tables per team and per language.
- **Log** (live, also across browser tabs): every sign-in, skipped launch, reset, load, translation, edit, confirmation, export and error with user, team, input file, language, output file, strings, characters, duration, engine and requests; filters and CSV export.
- Italian tooltips on every control.

**Note:** sign-ins, statistics and the log are stored in each browser (localStorage). Team-wide statistics across computers need a shared database.

## Deploy on Vercel (browser only)

On [vercel.com](https://vercel.com) choose **Add New → Project** and import `jonlewuk-ship-it/localiser`. No build settings and no environment variables are needed: it is a static page.

The automatic route uses Google's free web endpoint (`translate.googleapis.com`, `client=gtx`). It is unofficial: Google may slow it down or block it after heavy use. If that happens, wait a few minutes or use the by-hand route.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | The page: upload, languages, review grid, downloads |
| `core.js` | Reads, writes and checks the Localizer text format; protects placeholders; calls Google Translate |

Work in progress is kept in the browser (localStorage) until another file is loaded.

## Import back into Localizer

Put the downloaded file where Localizer expects it (same name pattern as your export, e.g. `MyProgram.PT.txt`) and import it into the matching language file. Test the first time with one language and check a few strings in Language Manager.


## Intro
One continuous scene in space, no slides (about 18 s, click or any key to skip):
- The ACCA logo floats at the centre, extruded, inside five 3D rings on different axes that pass behind and in front of it. The same core (`makeCore`) is Vitruvius in the translation console, where the logo turns and the rings speed up while processing.
- Sixteen information panels from accasoftware.com/en/about-us arrive from the depth, float around the core and flow into it (1989 COMET, 1990 PriMus, 1991 PriMus-Win, 1996 TerMus, 1998 CerTus, 2003 Prezzari-net, 2004 EdiLus, 2008 PriMus-DCF, 2010 Edificius, 2015 Real Time Rendering, 2018 usBIM.platform, 2019 and 2020 buildingSMART Awards, 2022, 2023 usBIM.geotwin, 2025 Fabbrica di San Pietro). Ten on phones.
- The PriMus, EdiLus and Edificius logos load from ACCA's own CDN; if they can't be reached the name is written instead.
- Around it: mission lines, key numbers, AEC terms in several languages, and the years of knowledge, counted from `FOUNDED = 1989`.

## Header
- The app logo is the ringed ACCA core, live (`#brandCv`). When the intro ends, the core flies from the centre and docks there.
- **Vitruvius Agent Online** is a living tag: a breathing membrane with a heartbeat, an eye that follows the pointer and blinks, a pulse line (wide screens), and short lines typed according to the state of the work (strings waiting, rows to check, terms in mind). Click it to make it speak. While translating it turns gold and reads "Vitruvius Agent Working". Narrow screens show the eye only; reduced motion shows it still.

## First access: setup wizard
Name, international team, AI engine, confirm. Google Translate is free and preselected; Claude asks for the **team's own Anthropic API token**, which is checked with Anthropic before it is accepted.
- Settings are remembered per team on that computer (`locx_cfg`). The token can be kept for the session only. It is sent only to Anthropic and never goes into the log, the saved work or the exports.
- The next sign-in of a known person takes one click. **AI settings**, beside the launch button, changes engine or token at any time; the engine list beside it switches directly.

## English in the native file
A source string that is already English is confirmed and stays English **in every language**. The app checks this by itself when a file is opened, when work is resumed, before and after translation; **Keep English sources** in Review repeats it: by its words, by an English translation identical to the source, and (Vercel version) by asking Google for the few rows that do not look Italian. Unticking Keep undoes a row, ticking it keeps any row by hand. Rows being edited by hand are not touched.

## Localisation rules (built in)
- **Code identifiers are never translated** (e.g. `WODDlgAddFavorites`, `WODMEPDlgClcHvacAeraulicoDatiClcSerranda`): copied unchanged to every language.
- **Strings already in English in the native file stay in English** in every language.
- **Exceptions box** (Options → "Exceptions · never translate"): comma-separated acronyms and terms your team adds; they are copied unchanged and never sent to review.
- **Acronyms are never translated**: IFC, BCF, IDS, BIM, GIS, CDE, MEP, DXF, PDF, NTC, UNI, EN, ISO… (also with numbers: IFC4, NTC2018, ISO 19650). Any other acronym is kept as written and the row is sent to **manual review**.
- **Units of measurement are never translated**: kg, m, m2, m3, m², cm, mm, kN, kPa, MPa, kW, °C… (also kg/m3, [m], 10 m).
- **HTML and quotes**: tags, attributes and entities keep the same structure; a translation never gets extra quote marks and must have **exactly as many `"` as the native string** (extra ones are removed, missing ones are flagged).
- These rows show as *Never translated* in Review (filter "Never translated (rules)"); untick **Keep** to translate one anyway.

## Team features
- Sign in with name and team, **Log out** from the header.
- **Log**: localisation task history (one task per file, user and day: loaded → translated → edits/confirmations → exported) above the full activity log.

## Performance (large files)
- Review shows rows in blocks of 150 as you scroll; checks are cached per row and language.
- No full redraw while translating: one redraw at the end.
- Google requests run up to 4 at a time, with automatic retries on network errors and "too many requests".
- Work is saved in the browser with a short delay; files larger than the ~5 MB localStorage limit are saved in IndexedDB, so nothing is lost on reload.
- Measured on 15,000 strings: load 0.6 s, review opens in 0.1 s, 5 languages translated in about 2 min 40 s.

## Long texts
- Google refuses very long requests (a 9,000-character string used to fail with "Google Translate answered 400"). Text over ~900 characters is now cut after a sentence (or a space, never inside a tag or an entity), translated in pieces and joined back exactly; every request stays under ~2,000 characters.

## Safe loading
- Storage sizes (KB, MB, GB, TB, PB, EB, KiB…, Mbps…) are never translated nor reviewed.
- English safety net: when Google returns an English phrase unchanged and nothing in it looks Italian, the phrase was English: it stays English in every language without verification.
- Review: a translation identical to the Italian source (names, codes, English text) is set to translated and confirmed automatically.
- "OK" in any form (OK, &OK, O&K, Ok) is never translated nor checked; strings already in English stay in English in every language without verification.
- Only Localizer native text exports are loaded. A line is a string only when its ID is one token (a number or Form.Component.Property): anything else is kept byte for byte.
- XML files are refused with a clear message (e.g. a usBIM i18n export with `<ROW Value_IT="…" Value_EN="…">`), so they can't be damaged on export.
- Review: the ID column adapts to the file's IDs (full ID on hover) and can be hidden with **IDs**; search by ID still works.

## Translation memory (TMX)
- After loading the native .txt, click **Translation memory (.tmx)** and pick the team's TMX (any size: it is read in chunks).
- The TMX is read **only in your browser**: nothing is uploaded or stored. Only the translations this file needs are kept.
- Exact matches are applied and **confirmed**; similar matches (spacing, & shortcut, letter case) are applied and sent to **review**.
- Only the strings still missing go to Google or Claude. TM rows are never re-sent, even with "Only empty rows" off.
- Language codes: it → native, en → EN, pt-BR → PTB, pt/pt-PT → PT, es → ES, de → DE, fr → FR (others by their first two letters).
- Measured: 210,000 units (45 MB) read and applied in about 2 seconds.

## XML dictionary (Italian → English)
- **XML dictionary (IT → EN)** next to the TMX button: same behaviour (exact matches confirmed, similar ones to review, read only in the browser, nothing stored).
- Recognised shapes: XLIFF 1.x/2.x (`source`/`target`), TBX (`langSet` it/en), and simple XML with `<it>`/`<en>`, `<source>`/`<target>`, `lang="it"`/`lang="en"` children, or `it="…" en="…"` attributes. A TMX saved as .xml is read as TMX.
- Encodings: UTF-8, UTF-16 (BOM) and the encoding declared in the XML header (e.g. windows-1252).
- Several memories and dictionaries can be loaded one after the other: the counts add up.
- **Update XML dictionary**: after translating into English, adds every Italian → English pair that is translated and confirmed (not still "to check") and not yet in the loaded XML. Each new entry is a copy of the last existing entry (same elements, attributes and indentation; XLIFF ids continue), inserted right after it: the rest of the file stays byte for byte, in its encoding (UTF-8, UTF-16 or Windows-1252). The file downloads with the same name. Without a loaded XML it creates `ACCA_dictionary_IT-EN.xml`. The loaded XML is remembered in this browser.
- Localizer's `.lr` repository is a binary format without public documentation: not supported.

## Claude engine: ACCA context
- Selecting Claude fills "About the program" with the ACCA AECO/BIM context (BIM authoring, structural design, MEP, quantity take-off and cost estimating, site safety, GIS, usBIM). It stays editable.
- Short terms from the TMX (up to 3 words) found in each batch are sent to Claude as approved terminology.
- Google Translate (free) cannot use a context: for Google the TMX does the job.

## Vitruvius, the ACCA translation agent
Named after Marcus Vitruvius Pollio: architect, engineer and technical consultant to Augustus, author of *De architectura*, the oldest surviving treatise on building. Like ACCA's products, the name ends in "-us".

## AI agent interface (HUD)
- Jarvis-style HUD: corner-framed modules, grid and scanlines, agent status in the header ("Agent online" / "Agent processing").
- During a translation the agent console shows the work: parts of the **source UI** (menus, labels, buttons built from the file's own strings) are extracted, sent into the **AEC-BIM core** (dictionary lookup, memory, engine, checks for tags, quotes and units) and **re-inserted** translated into the target UI. A terminal line logs EXTRACT · LOOKUP · TRANSLATE · REINSERT.
- 3D stage: the source and target screens stand still, tilted in relief (thick bezel, deep shadow) with a light glowing behind them, and are revealed in 3D when a run starts; extracted parts lift out towards the viewer and fly in 3D to the core. At the centre the ACCA logo pulses with a glow when idle and rotates and glows stronger while processing, inside flat Jarvis-style rings that spin in their own plane. Status colours follow each term: cyan acquired, yellow processing, green translated and reinserted, orange to check (with a legend). Each native string is caught by the rings, runs once around the logo and is thrown out to the target screen, where it flips into place. Reduced-motion settings turn the motion off.
- Live term feed: every translated string with time, language, ID, Italian source, translation, method (Google, Claude, Dictionary, Memory), checks and the AEC-BIM terms found; counters per method; the latest rows stay listed after the run (hover for the full text).

## AEC-BIM dictionary (editor)
- **Dictionary** in the header opens an editor window: one entry per line, `italiano = traduzione` (also tab or `->`), `#` for notes, a tab per language, line numbers, and a live preview with + new, ~ changed, − removed, lines to fix and how many strings of the file use the terms.
- Alternatives: `computo = bill of quantities | estimate`: the first is used when a whole string matches, all are accepted by the check.
- Acronym translations: `EP = PL` (uppercase key) replaces the acronym as a whole word in the translation (never inside other words, tags or entities) and acronyms listed here are not sent to review.
- Import from XML (XLIFF, TBX, simple XML), TMX or text; add short terms from the loaded memory; export as XML.
- Saved in this browser (starts with ~50 English AEC-BIM terms you can change). Saving is blocked while a line is malformed. Ctrl+S saves.
- Used everywhere: whole strings that are an entry are applied before translating; in Review a row is flagged when a dictionary term is not translated with its approved term (can be switched off); Claude receives the terms as approved terminology.
- Every save is recorded: an edit history in the window (who, when, added/changed/removed, before → after) and a "Dictionary edited" event in the Event Tracker.

## Event Tracker
- The Events page filters by user, team, file, language, event type, date range and free text (e.g. a dictionary term), and groups by day, team, user, language, file or event type, with collapsible groups and per-group totals. CSV export follows the filters.
