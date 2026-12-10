// Qué rutas no piden login. Portado del patrón de src/lib/rutas-publicas.ts
// de CadaMes. AJUSTAR a medida que se agreguen pantallas públicas (landing,
// precios, etc.).

export const RUTAS_PUBLICAS = [
  "/login",
  "/registro",
  "/olvide",
  "/reset",
  "/auth/callback",
  // La política de privacidad del sistema (la pide Google para la aplicación de Google Drive).
  "/privacidad",
  "/api/meli/notificaciones",
  "/api/meli/barrido",
  // La creación automática de lo que falta en ML: la llama pg_cron con meli_llave.
  "/api/meli/auto-altas",
  "/api/meli/catalogo-propio",
  "/api/meli/previa-resumen",
  // Publicidad: la lectura de cada hora (sólo lee de ML); la llama pg_cron con meli_llave.
  "/api/meli/publicidad",
  // Ventas de ML de los últimos 12 meses (sólo lee de ML, escribe ml_venta); la llama pg_cron con meli_llave.
  "/api/meli/ventas",
  "/api/erp/tareas",
  // Los avisos por mail de los pedidos de la tienda: la llama pg_cron con erp_llave.
  "/api/correo/cola",
  "/api/mensajes/repaso",
  // La llama la base (pg_net) al cambiar el stock; se autentica con erp_llave.
  "/api/erp/stock",
  // La tienda web es pública (sus compradores no son usuarios del sistema).
  "/tienda",
  // Un dominio que apunta a Laucen y ninguna tienda tiene cargado (middleware.ts).
  "/dominio-no-configurado",
  "/api/tienda",
  "/api/radar/cron",
  "/api/china/foto",
  "/api/piloto/tanda",
  "/api/costos-ml/cron",
  "/api/tipo-cambio/cron",
  "/api/seguimiento/cron",
  "/api/analisis-diario/cron",
  // La vuelta del Libro de IVA al Drive a pedido: la protege erp_llave (la de cada noche va por /api/erp/tareas).
  "/api/libros-iva/cron",
  // Las vueltas del precio de mercado: se relanzan solas; las protege el token de la tanda.
  "/api/precios-mercado",
  // El motor de Market Pro (lo llama la base cada 2 minutos y se llama a sí mismo); lo protege el token de la llave.
  "/api/marketpro",
  "/api/vendedor-referente",
  "/api/referentes-ia",
  // La API del cimiento: se autentica con el token de cada canal, no con la sesión.
  "/api/pedidos",
  "/api/catalogo",
  // Los avisos de WhatsApp (Meta): se verifican con la firma de la app.
  "/api/whatsapp/webhook",
  // Los mensajes directos de Instagram: se verifican con la firma de la app de Meta de Instagram.
  "/api/instagram/webhook",
  // El PDF de una factura por su enlace con código al azar (el documento y el botón de WhatsApp, lib/facturacion/envio.ts):
  // sin esto, WhatsApp bajaba la pantalla de ingreso en vez del PDF (Fer, 25/10).
  "/api/factura",
  // Los avisos de Windows: los pide la base (pg_cron) con erp_llave; el portero del navegador es un archivo suelto.
  "/api/avisos/push",
  // La exportación de Mercado Pago: la pide la base (pg_net) con erp_llave; sólo lee de Mercado Pago.
  "/api/mercadopago/exportacion",
  // El diagnóstico de Apify: lo pide la base (pg_net) con erp_llave; lee corridas y prueba búsquedas de unos centavos.
  "/api/diagnostico/apify",
  // El diagnóstico de Andreani: lo pide la base (pg_net) con erp_llave; nunca devuelve la credencial.
  "/api/diagnostico/andreani",
  "/api/diagnostico/piso",
  "/sw-avisos.js",
  // Lo que pide el celular para instalar Laucen (app/manifest.ts).
  "/manifest.webmanifest",
];

/** La landing ("/") es pública y es la única ruta exacta que no pide login;
 *  todo lo demás bajo "/" sí lo pide. */
export function esRutaPublica(pathname: string): boolean {
  if (pathname === "/") return true;
  return RUTAS_PUBLICAS.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}
