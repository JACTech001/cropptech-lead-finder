import { handler } from "../src/server.js";

export default async function vercelHandler(req, res) {
  const incoming = new URL(req.url, `https://${req.headers.host || "localhost"}`);
  if (incoming.pathname === "/api/index" && incoming.searchParams.has("route")) {
    const route = incoming.searchParams.get("route") || "";
    incoming.searchParams.delete("route");
    req.url = `/${route.replace(/^\\/+/, "")}${incoming.search}`;
  }
  return handler(req, res);
}
