"use server";

// «Para revisar» de la regla de precio (Fer, 1/12): una persona miró el aviso de un producto y lo da por revisado.

import { revalidatePath } from "next/cache";
import { entrarErp } from "@/app/componentes/erp";
import { intentar, id } from "@/lib/erp/acciones";
import { marcarAvisosVistos, llevarAlObjetivo } from "@/lib/seguimiento/regla";
import { deFondo } from "@/lib/tareas-fondo";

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

/** «Llevar al objetivo» (Fer, 2/12): acepta el precio que pide la regla, aunque quede debajo del piso (se avisa antes). */
export async function accionLlevarObjetivo(fd: FormData) {
  const s = await entrarErp("productos_ver");
  const pid = id(fd, "producto_id");
  return deFondo(s, `seguimiento-objetivo-${pid}`, "Llevar la Clásica al objetivo", async () => {
    const r = await llevarAlObjetivo(s.org.id, pid, s.usuario.id);
    revalidatePath("/catalogo/seguimientos/revisar");
    revalidatePath(`/catalogo/productos/${pid}`);
    return r;
  });
}
