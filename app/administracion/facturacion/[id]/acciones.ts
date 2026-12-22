"use server";

// Anular una factura autorizada con una nota de crédito total.

import { una, ErrorErp } from "@/lib/erp/base";
import { puedeVerTodo, sqlComprobanteVisible } from "@/lib/ver-todo";
import { revalidatePath } from "next/cache";
import { entrarErp } from "@/app/componentes/erp";
import { intentar, id } from "@/lib/erp/acciones";
import { prepararNotaCredito, emitir } from "@/lib/arca/facturar";

export async function accionAnular(fd: FormData) {
  const s = await entrarErp("facturacion_ver");
  const fid = id(fd);
  await intentar(`/administracion/facturacion/${fid}`, async () => {
    if (!(await una(`select 1 from comprobante cb where cb.id = $1 and cb.organizacion_id = $2 and ${sqlComprobanteVisible(puedeVerTodo(s))}`, [fid, s.org.id]))) throw new ErrorErp("La factura no existe.");
    const nc = await prepararNotaCredito(s.org.id, fid, s.usuario.id);
    const r = await emitir(s.org.id, nc);
    revalidatePath("/administracion/facturacion");
    // Rechazada o no: se va a ver la nota de crédito (ahí se reintenta).
    const destino = `/administracion/facturacion/${nc}`;
    if (r.estado !== "autorizado") return { ir: `${destino}?error=${encodeURIComponent(r.mensaje)}` };
    return { ir: `${destino}?ok=${encodeURIComponent(r.mensaje)}` };
  });
}
