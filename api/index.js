import { handler } from "../src/server.js";

export default async function vercelHandler(req, res) {
  const incoming = new URL(req.url, `https://${req.headers.host || "localhost"}`);
  if ((incoming.pathname === "/api/index.js" || incoming.pathname === "/api/index") && incoming.searchParams.has("route")) {
    const route = incoming.searchParams.get("route") || "";
    incoming.searchParams.delete("route");
    const normalizedRoute = route.startsWith("/") ? route.slice(1) : route;
    req.url = `/${normalizedRoute}${incoming.search}`;
  }
  return handler(req, res);
}
