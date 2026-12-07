// Satellite photo tiles for Seoul, from 브이월드 (vworld.kr, WMTS layer "Satellite", zoom 6–19).
//   GET /api/satellite/<z>/<x>/<y> → one 256 px jpeg tile (x = column, y = row, the usual web map numbering)
// The key stays on the server (.env.local: V_WORLD_DATA_KEY). Tiles are photos, so the browser may keep them for a day.
import type { NextRequest } from "next/server";

const KEY = process.env.V_WORLD_DATA_KEY;

export async function GET(_request: NextRequest, ctx: RouteContext<"/api/satellite/[z]/[x]/[y]">) {
  if (!KEY) return Response.json({ error: "V_WORLD_DATA_KEY is missing on the server." }, { status: 500 });
  const { z, x, y } = await ctx.params;
  if (![z, x, y].every((v) => /^\d+$/.test(v))) return new Response("bad tile", { status: 400 });
  // 브이월드 asks for row before column: …/Satellite/{z}/{row}/{col}.jpeg
  const res = await fetch(`https://api.vworld.kr/req/wmts/1.0.0/${KEY}/Satellite/${z}/${y}/${x}.jpeg`);
  if (!res.ok || !res.headers.get("content-type")?.startsWith("image/")) return new Response("no tile", { status: 502 });
  return new Response(res.body, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400" } });
}
