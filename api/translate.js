// Vercel serverless function: POST /api/translate
// Body: { lang, langName, context, keep, items: [{ k, text }] }  ->  { translations: { k: text } }
// Needs the environment variable ANTHROPIC_API_KEY (Vercel > Project > Settings > Environment Variables).
const core = require("../core.js");

module.exports = async function handler(req, res) {
  if (req.method !== "POST") { res.status(405).json({ error: "Use POST" }); return; }
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) { res.status(500).json({ error: "ANTHROPIC_API_KEY is not set on the server" }); return; }

  const job = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  if (!Array.isArray(job.items) || !job.items.length || job.items.length > 200) {
    res.status(400).json({ error: "Send 1 to 200 items" }); return;
  }

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
        max_tokens: 8000,
        messages: [{ role: "user", content: core.buildPrompt(job) }]
      })
    });
    const data = await r.json();
    if (!r.ok) { res.status(502).json({ error: (data.error && data.error.message) || "Anthropic API error " + r.status }); return; }
    const text = (data.content || []).filter(c => c.type === "text").map(c => c.text).join("");
    res.status(200).json({ translations: core.parseReply(text) });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
};
