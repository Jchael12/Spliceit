const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type,Authorization,x-payment-signature",
  "Access-Control-Max-Age": "86400",
};

/**
 * Vercel static deployment guard.
 *
 * The local Node server provides auth, state sync, and payment intents through
 * a JSON file. Vercel serverless functions cannot rely on that file, so the
 * deployed app runs in device-only mode unless an external database is added.
 */
export default function handler(req, res) {
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    res.setHeader(key, value);
  }

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  const rawPath = req.query?.path;
  const segments = Array.isArray(rawPath)
    ? rawPath
    : rawPath
      ? [rawPath]
      : [];
  const path = segments.join("/");

  if (path === "health" && req.method === "GET") {
    res.status(200).json({ ok: true, version: 1, static: true, demo: true });
    return;
  }

  res.status(501).json({
    error:
      "Cloud sync and payment APIs are disabled on this static Vercel deployment. Use device-only mode.",
    demo: true,
  });
}
