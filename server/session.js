export function cookie(req, name) {
  const part = (req.headers?.cookie || "").split(/;\s*/).find(item => item.startsWith(name + "="));
  return part?.slice(name.length + 1) || "";
}

export function sessionCookies(res, access = "", refresh = "") {
  const make = (name, value, age) =>
    `__Host-${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${value ? age : 0}`;
  res.setHeader("Set-Cookie", [
    make("splice", access, 3600),
    make("renew", refresh, 604800),
  ]);
}

export function trustedRequest(req, origin) {
  if (["GET","OPTIONS","HEAD"].includes(req.method)) return true;
  const site = req.headers?.["sec-fetch-site"];
  if (site && site !== "same-origin") return false;
  const source = req.headers?.origin;
  if (source) return source === origin || source === "https://" + req.headers.host;
  return !req.headers?.cookie || req.headers["x-spliceit"] === "1";
}
