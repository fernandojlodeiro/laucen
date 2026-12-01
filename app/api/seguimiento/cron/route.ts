// La vuelta diaria del seguimiento de publicaciones (lib/seguimiento/): Vercel
// Cron (vercel.json), a la madrugada. Lee las seguidas que tocan según
// «Cada cuántos días» de Configuración › Seguimiento de publicaciones (las de
// catálogo por la API; las comunes con Apify, dentro del tope del mes). Si
// CRON_SECRET está cargada en Vercel, se exige (como en el Radar). Antes, reemplaza las MLAU que Cowork resolvió y
// revisa las reglas de precio con piso por margen, así el piso sigue al dólar del día (Fer, 1/12).

import { asegurarEsquemaErp } from "@/lib/erp/esquema";
import { aplicarMlauEncontradas, leerSeguidas, orgsConSeguimiento } from "@/lib/seguimiento";
import { revisarReglasPorMargen } from "@/lib/seguimiento/regla";
import { seguirTandas } from "@/lib/compras/precio-mercado";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const secreto = process.env.CRON_SECRET;
  if (secreto && req.headers.get("authorization") !== `Bearer ${secreto}`) {
    return new Response("no autorizado", { status: 401 });
  }
  await asegurarEsquemaErp();
  const informe: Record<string, unknown> = {};
  const orgs = await orgsConSeguimiento();
  // El piso por margen con el dólar de hoy: hasta 60 s en total (las que no lleguen, se revisan al leer sus seguidas o mañana).
  const tope = Date.now() + 60_000;
  for (const org of orgs) informe[`${org}:reglas`] = await revisarReglasPorMargen(org, tope).catch((e) => String(e));
  for (const org of orgs) {
    // Primero, las MLAU a las que Cowork les encontró la MLA: así la MLA ya entra en esta vuelta.
    const mlau = await aplicarMlauEncontradas(org).catch((e) => String(e));
    informe[org] = { mlau, ...(await leerSeguidas(org).catch((e) => ({ error: String(e) }))) };
  }
  informe.preciosMercado = await seguirTandas().catch((e) => String(e));
  return Response.json(informe);
}
