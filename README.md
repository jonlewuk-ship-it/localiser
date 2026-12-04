# Localiser Translator

Translate the **native Italian strings** exported by Korzh Localizer into other languages (English, Portuguese, French, German, Spanish, or any language you add) and get back `.txt` files in the same format, ready to import into Localizer.

## How it works

1. **Load** the native `.txt` (for example `ACCA_GM.EN.txt`). The page reads the Localizer format:
   ```
   ;Format:Numbers;Delimiter:Comma
   1:"ACCA Google Maps Importer"
   6:"Vista mappa","Vista satellite","Vista ibrida","Vista rilievo"
   ;Constants
   ;External
   ```
2. **Pick languages** and describe the program (context). List terms that must never be translated.
3. **Translate**: Claude translates every string, keeping `&` shortcuts, `%s` placeholders, spaces and final punctuation.
4. **Review**: each row shows the Italian text, the translation and automatic checks. Edit any cell, or tick *Keep* to leave a string in Italian.
5. **Download** one `.txt` per language (`ACCA_GM.PT.txt`, …) or all of them in a `.zip`.

What is written back unchanged: lines starting with `;`, IDs, line order, list items (`6:"a","b"`), quoting (`"` doubled as `""`), line endings (CRLF) and the encoding of the source file (ANSI by default; UTF-8 can be chosen). Only the text inside the quotes changes.

## Deploy on Vercel (browser only)

1. On [vercel.com](https://vercel.com) choose **Add New → Project** and import `jonlewuk-ship-it/localiser`. No build settings are needed.
2. In the project, open **Settings → Environment Variables** and add `ANTHROPIC_API_KEY` with your key from [console.anthropic.com](https://console.anthropic.com). Optional: `ANTHROPIC_MODEL` (default `claude-sonnet-5-5`).
3. **Redeploy** so the key is picked up.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | The page: upload, languages, review grid, downloads |
| `core.js` | Reads, writes and checks the Localizer text format; builds the translation prompt |
| `api/translate.js` | Vercel function that calls the Anthropic API with the server-side key |

The key never reaches the browser. Work in progress is kept in the browser (localStorage) until another file is loaded.

## Import back into Localizer

Put the downloaded file where Localizer expects it (same name pattern as your export, e.g. `ACCA_GM.PT.txt`) and import it into the matching language file. Test the first time with one language and check a few strings in Language Manager.
