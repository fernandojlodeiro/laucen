// Diagnóstico de Andreani (orden #1200): lo llama la base (pg_net) con ?clave= (tabla erp_llave) y la respuesta se lee
// de net._http_response. Nunca devuelve la credencial ni la llave de sesión.
//   · ?accion=probar&org=uuid: entra, lista los contratos y cotiza la caja estándar (lo mismo que «Probar con Andreani»);
//   · ?accion=cuenta&org=uuid: qué datos devuelve Andreani al entrar (sin la llave), para ver la forma;
//   · ?accion=sucursales&org=uuid&cp=5000: las sucursales de un código postal;
//   · ?accion=envios&org=uuid&remitos=1,2: el estado de esos envíos (por número de pedido de Laucen);
//   · ?accion=cotizar&org=uuid&tipo=andreani|andreani_sucursal&cp=5000&var=12:1,34:2&valor=50000: lo que cotiza la tienda.

import { pool } from "@/db";
import { motivoErp } from "@/lib/erp/base";
import * as api from "@/lib/andreani/api";
import { conToken, cotizarAndreani, probarAndreani } from "@/lib/andreani/envios";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const u = new URL(req.url);
  const clave = u.searchParams.get("clave");
  const ok = clave ? await pool.query("select 1 from erp_llave where id = 1 and clave = $1", [clave]) : null;
  if (!ok?.rowCount) return new Response("No", { status: 403 });
  const org = u.searchParams.get("org") ?? "";
  const accion = u.searchParams.get("accion");
  try {
    if (accion === "probar") return Response.json({ ok: true, texto: await probarAndreani(org, u.searchParams.get("cp") ?? "5000") });
    if (accion === "cuenta") {
      const f = await pool.query<{ cuenta: unknown }>("select cuenta from andreani_config where organizacion_id = $1", [org]);
      return Response.json({ cuenta: f.rows[0]?.cuenta ?? null });
    }
    if (accion === "sucursales") return Response.json(await conToken(org, (t) => api.sucursales(t, u.searchParams.get("cp") ?? "5000")));
    if (accion === "envios") return Response.json(await conToken(org, (t) => api.envios(t, (u.searchParams.get("remitos") ?? "").split(",").filter(Boolean))));
    if (accion === "cotizar") {
      const items = (u.searchParams.get("var") ?? "").split(",").filter(Boolean).map((x) => { const [v, c] = x.split(":"); return { variacionId: Number(v), cantidad: Number(c || 1) }; });
      return Response.json(await cotizarAndreani(org, u.searchParams.get("tipo") ?? "andreani", items, u.searchParams.get("cp") ?? "5000", Number(u.searchParams.get("valor") ?? 0)));
    }
    return new Response("Acción desconocida", { status: 400 });
  } catch (e) {
    return Response.json({ ok: false, motivo: motivoErp(e) });
  }
}
