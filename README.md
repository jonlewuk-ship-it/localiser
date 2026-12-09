# Localiser Translator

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

- **Animated intro** (about 6 seconds): 27+ language codes flip and rotate on a 3D sphere, break into particles that bond into the ACCA logo (`acca-logo.png`, transparent background), which holds for 3 seconds before the app opens. If the image cannot load, the particles form the Localiser cube mark instead. Click or press a key to skip; off for people who turn off animations.
- Futuristic, simplified console: dark graphite or light theme (follows the device), four steps (**Load → Translate → Review → Export**), secondary settings folded under *Options* and *File options*.
- Italian tooltips on every control: hover, or tap the **i** buttons.
- **File data sheet**: strings, words, characters, IDs, HTML strings, duplicates, encoding, line endings, sections, lists, placeholders, shortcuts, longest string, file date and load date.
- **Per-language status**: output file name, translated / total, to verify, date, duration, engine.
- **Event log**: every load, translation, edit, confirmation, export and error, with time, input file name, language, output file name, number of strings, duration and details. Filter by input file, language and event; export as CSV (opens in Excel); history is kept in the browser across files.
- **Localisation report**: copy it, or find it in the `.zip` as `REPORT_<name>.txt` (includes this file's event log).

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
