"use server";

// Configuración › Métodos de envío › Andreani: graba la cuenta de Andreani y la prueba.

import { revalidatePath } from "next/cache";
import { entrarErp } from "@/app/componentes/erp";
import { ErrorErp } from "@/lib/erp/base";
import { intentar, texto, entero, numero } from "@/lib/erp/acciones";
import { deFondo } from "@/lib/tareas-fondo";
import { guardarConfigAndreani, probarAndreani } from "@/lib/andreani/envios";

const VOLVER = "/config/envios/andreani";

export async function accionGuardarAndreani(fd: FormData) {
  const s = await entrarErp("tienda_config");
  await intentar(VOLVER, async () => {
    const t = (k: string) => texto(fd, k) ?? "";
    const cp = t("origen_cp");
    if (cp && !/^([A-Za-z]?\d{4}[A-Za-z]{0,3})$/.test(cp.replace(/\s/g, ""))) throw new ErrorErp("El código postal de origen no parece válido (ej. 5013 o X5013ABC).");
    const peso = entero(fd, "peso_std_g") ?? 0;
    const caja = { largo: numero(fd, "caja_largo") ?? 0, ancho: numero(fd, "caja_ancho") ?? 0, alto: numero(fd, "caja_alto") ?? 0 };
    if (peso <= 0 || caja.largo <= 0 || caja.ancho <= 0 || caja.alto <= 0) throw new ErrorErp("Completá el peso y las medidas de la caja estándar (mayores que cero).");
    const credencial = (texto(fd, "credencial") ?? "").replace(/\s/g, "") || null;
    const aviso = await guardarConfigAndreani(s.org.id, {
      credencial,
      origen: { calle: t("origen_calle"), numero: t("origen_numero"), piso: t("origen_piso"), cp, localidad: t("origen_localidad"),
        provincia: t("origen_provincia"), remitente: t("origen_remitente"), email: t("origen_email"), telefono: t("origen_telefono") },
      sucursalOrigen: (texto(fd, "sucursal_origen") ?? "").trim() || null, pesoStdG: peso, caja,
    });
    revalidatePath(VOLVER);
    const ok = aviso ? `Grabado. ${aviso}` : "Grabado. Probá la conexión con «Probar con Andreani».";
    return { ir: `${VOLVER}?ok=${encodeURIComponent(ok)}` };
  });
}

export async function accionProbarAndreani(_fd: FormData) {
  const s = await entrarErp("tienda_config");
  return deFondo(s, "andreani-probar", "Prueba con Andreani", () => probarAndreani(s.org.id));
}
