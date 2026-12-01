"use server";

// «Para revisar» de la regla de precio (Fer, 1/12): una persona miró el aviso de un producto y lo da por revisado.

import { revalidatePath } from "next/cache";
import { entrarErp } from "@/app/componentes/erp";
import { intentar, id } from "@/lib/erp/acciones";
import { marcarAvisosVistos } from "@/lib/seguimiento/regla";

export async function accionAvisoRevisado(fd: FormData) {
  const s = await entrarErp("productos_ver");
  const pid = id(fd, "producto_id");
  const ver = String(fd.get("ver") ?? "");
  await intentar(`/catalogo/seguimientos/revisar${ver ? `?ver=${encodeURIComponent(ver)}` : ""}`, async () => {
    await marcarAvisosVistos(s.org.id, [pid], s.usuario.id);
    revalidatePath("/catalogo/seguimientos/revisar");
    return "Revisado: sale de la lista hasta que cambie algo.";
  });
}
