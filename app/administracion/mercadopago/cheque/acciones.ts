"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { entrarErp } from "@/app/componentes/erp";
import { lanzarTarea } from "@/lib/tareas-fondo";
import { consulta } from "@/lib/erp/base";
import { vueltaCheque } from "@/lib/mercadopago/cheque";

const PAGINA = "/administracion/mercadopago/cheque";

export async function accionActualizarCheque(_fd: FormData): Promise<{ ok: boolean; mensaje?: string }> {
  const s = await entrarErp("mercadopago_ver");
  await lanzarTarea(s.org.id, s.usuario.id, "cheque", "Impuesto al cheque", async () => {
    const r = await vueltaCheque(s.org.id, true);
    revalidatePath(PAGINA);
    return r;
  });
  return { ok: true };
}

export async function accionGrabarCuentaCheque(fd: FormData) {
  const s = await entrarErp("mercadopago_ver");
  const email = String(fd.get("email") ?? "").trim();
  const cvu = String(fd.get("cvu") ?? "").replace(/\D/g, "");
  const emisor = Number(fd.get("emisor")) || null;
  if (!email) redirect(PAGINA);
  if (cvu && cvu.length !== 22) redirect(`${PAGINA}?editar=${encodeURIComponent(email)}&error=${encodeURIComponent("El CVU tiene 22 números.")}`);
  await consulta(`insert into mp_cheque_cuenta (organizacion_id, email, emisor_id, cvu)
    values ($1, $2, (select id from emisor where id = $3 and organizacion_id = $1), $4)
    on conflict (organizacion_id, email) do update set emisor_id = excluded.emisor_id, cvu = excluded.cvu`, [s.org.id, email, emisor, cvu || null]);
  revalidatePath(PAGINA);
  redirect(`${PAGINA}?ok=${encodeURIComponent("Grabado. Sale en el archivo al actualizarlo.")}`);
}
