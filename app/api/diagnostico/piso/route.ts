// El piso de la regla de precio (Fer, 10/12: nunca debajo del piso). Lo llama la base (pg_net) con ?clave= (tabla
// erp_llave) y la respuesta se lee de net._http_response.
//   · ?accion=contar&org=uuid: los productos con la regla prendida que hoy tienen la Clásica debajo del piso;
//   · ?accion=corregir&org=uuid: revisa todas las reglas prendidas ahora (lo debajo del piso sube al piso).

import { pool } from "@/db";
import { motivoErp } from "@/lib/erp/base";
import { debajoDelPiso, revisarReglasPorMargen } from "@/lib/seguimiento/regla";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const u = new URL(req.url);
  const clave = u.searchParams.get("clave");
  const ok = clave ? await pool.query("select 1 from erp_llave where id = 1 and clave = $1", [clave]) : null;
  if (!ok?.rowCount) return new Response("No", { status: 403 });
  const org = u.searchParams.get("org") ?? "";
  try {
    if (u.searchParams.get("accion") === "contar") { const xs = await debajoDelPiso(org); return Response.json({ cantidad: xs.length, productos: xs }); }
    if (u.searchParams.get("accion") === "corregir") return Response.json(await revisarReglasPorMargen(org, Date.now() + 270_000));
    return new Response("Acción desconocida", { status: 400 });
  } catch (e) {
    return Response.json({ ok: false, motivo: motivoErp(e) });
  }
}
