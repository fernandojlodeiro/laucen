// Los errores que avisa el asistente (Fer, 23/12). Una sesión programada de Code los toma cada hora, de 8 a 20, y arregla
// sólo los muy concretos; lo que toca precios, plata, stock, publicaciones o Mercado Libre lo deja «para_fer». La sesión
// sólo anota el resultado en asistente_pendiente: los mails salen de acá (app/api/erp/tareas).

import { consulta } from "@/lib/erp/base";
import { enviarMail, plantilla, escapar } from "@/lib/correo/mailer";
import { urlPanel } from "@/lib/tienda/dominios";

type Fila = { id: number; org: string; estado: "arreglado" | "para_fer"; pedido: string; resolucion: string | null; persona: string; email: string };

export async function avisarErroresDelAsistente(): Promise<number> {
  // Uno que una sesión tomó y no terminó no puede quedar colgado: pasa a Fer.
  await consulta(`update asistente_pendiente set estado = 'para_fer', resolucion = 'La revisión automática lo tomó y no lo terminó.'
    where estado = 'en_curso' and tomado_ts < now() - interval '3 hours'`);
  const filas = await consulta<Fila>(`
    select p.id::int, p.organizacion_id org, p.estado, p.pedido, p.resolucion, coalesce(nullif(u.nombre, ''), u.email) persona, u.email
      from asistente_pendiente p join usuarios u on u.id = p.usuario_id
     where p.tipo = 'error' and p.estado in ('arreglado', 'para_fer') and p.avisado_ts is null order by p.id limit 20`);
  const duenos = (process.env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim()).filter(Boolean);
  const panel = urlPanel();
  for (const f of filas) {
    const arreglado = f.estado === "arreglado";
    const titulo = arreglado ? "Se arregló un error que avisó el asistente" : "Un error necesita que lo decidas";
    const para = new Set(duenos.map((e) => e.toLowerCase()));
    // Quien lo avisó se entera cuando está arreglado.
    if (arreglado) para.add(f.email.toLowerCase());
    // Se da por avisado cuando le salió al dueño; si no (sin correo configurado, caída), se reintenta en la próxima vuelta.
    let avisado = duenos.length > 0;
    for (const email of para) {
      const esDueno = duenos.some((d) => d.toLowerCase() === email);
      const r = await enviarMail(f.org, {
        para: email, tipo: "error_asistente", clave: `error_asistente:${f.id}:${f.estado}:${email}`, asunto: titulo,
        remitente: { nombre: "Laucen", email: null },
        html: plantilla({ nombre: "Laucen", web: panel }, titulo,
          `<p><b>Lo avisó ${escapar(f.persona)}:</b> ${escapar(f.pedido)}</p><p><b>${arreglado ? "Qué se hizo" : "Por qué no se arregló solo"}:</b> ${escapar(f.resolucion ?? "")}</p>`,
          esDueno ? { texto: "Ver los pedidos", url: `${panel}/config/asistente/pendientes?estado=todos` } : { texto: "Abrir Laucen", url: panel }),
      });
      if (esDueno && !r.ok) avisado = false;
    }
    if (avisado) await consulta("update asistente_pendiente set avisado_ts = now() where id = $1", [f.id]);
  }
  return filas.length;
}
