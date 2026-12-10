"use server";

// «Para revisar» de la regla de precio (Fer, 1/12): una persona miró el aviso de un producto y lo da por revisado.

import { revalidatePath } from "next/cache";
import { entrarErp } from "@/app/componentes/erp";
import { intentar, id } from "@/lib/erp/acciones";
import { marcarAvisosVistos, venderDebajoDelPiso, volverALaRegla } from "@/lib/seguimiento/regla";
import { leerNumero } from "@/lib/numeros";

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

/** «Vender debajo del piso» (Fer, 10/12): con doble confirmación (el precio escrito dos veces). Lo puede usar cualquiera
 *  que vea productos. Desde ahí la regla no lo toca y el producto figura en Para revisar › Debajo del piso. */
export async function accionVenderDebajoPiso(fd: FormData) {
  const s = await entrarErp("productos_ver");
  const pid = id(fd, "producto_id");
  await intentar(`/catalogo/productos/${pid}?seccion=seguimiento`, async () => {
    const r = await venderDebajoDelPiso(s.org.id, pid, leerNumero(String(fd.get("precio") ?? "")) ?? 0, leerNumero(String(fd.get("repetido") ?? "")) ?? -1, s.usuario.id);
    revalidatePath(`/catalogo/productos/${pid}`);
    revalidatePath("/catalogo/seguimientos/revisar");
    return r;
  });
}

/** «Volver a la regla»: saca la marca de «debajo del piso»; la regla vuelve a mandar (si está debajo del piso, sube al piso). */
export async function accionVolverALaRegla(fd: FormData) {
  const s = await entrarErp("productos_ver");
  const pid = id(fd, "producto_id");
  const desde = String(fd.get("desde") ?? "") === "ficha" ? `/catalogo/productos/${pid}?seccion=seguimiento` : "/catalogo/seguimientos/revisar?ver=bajo_piso";
  await intentar(desde, async () => {
    const r = await volverALaRegla(s.org.id, pid, s.usuario.id);
    revalidatePath(`/catalogo/productos/${pid}`);
    revalidatePath("/catalogo/seguimientos/revisar");
    return `Vuelve a la regla. ${r}`;
  });
}
