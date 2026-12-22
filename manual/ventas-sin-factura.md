---
titulo: Ventas sin factura
menu: Ventas › Pedidos
ruta: /ventas/pedidos/[id]
rutas: /ventas/pedidos/[id]
permiso: ver_todo
resumen: Comprobantes internos («Pedido FC / NC») para las ventas que no llevan factura de ARCA, y el permiso «Ver todo».
---
## Para qué sirve
Para registrar ventas que no se facturan por ARCA (uso propio, familia, préstamos, mercadería que todavía no es una venta firme o lo que decida cada empresa). El pedido sigue el camino de siempre: se cobra, se prepara, se entrega y descuenta stock. En lugar de la factura sale un comprobante interno.

## Cómo se marca
- En un pedido: el interruptor **Sin factura** de la ficha del pedido.
- En un cliente: la casilla **No facturarle** de su ficha. Todo pedido nuevo de ese cliente nace con «Sin factura» prendido; en un pedido puntual se puede apagar.
- En los pedidos de Mercado Libre no se puede prender: Mercado Libre exige la factura real.
- Con una factura de ARCA vigente no se puede prender, y con un «Pedido FC» vigente no se puede apagar: primero se anula el comprobante.

## El comprobante interno
- Sale en el mismo momento en que saldría la factura automática, o a mano desde el pedido.
- Se llama **Pedido FC** y el número de pedido (por ejemplo, Pedido FC 151184). La nota de crédito es **Pedido NC** y el número de pedido; si hay más de una para el mismo pedido, se agrega -2, -3…
- El PDF no lleva letra, CAE ni código QR, y dice «Documento no válido como factura».
- No se manda a ARCA, no entra al libro de IVA ni se sube a Mercado Libre.

## Cuenta corriente, estadísticas e informes
Los renglones de los comprobantes internos van mezclados con las facturas en la cuenta del cliente, se cancelan con recibos igual que una factura y cuentan para el límite de crédito. En Facturación se ven los subtotales con factura y sin factura, y el total.

## El permiso «Ver todo»
Es un interruptor de cada persona, en Configuración › Usuarios y roles. Lo cambia sólo quien lo tiene; el superadministrador lo tiene siempre. Sin él, las marcas, los comprobantes internos, sus renglones de cuenta corriente y sus ventas no aparecen en ninguna pantalla, informe ni Excel: el pedido se ve y se prepara como cualquier otro.

## Los libros para el contador
En [Contabilidad](/administracion/contabilidad), quien tiene «Ver todo» ve además el desplegable **Ventas**: con **Sólo oficial**, el libro diario, el mayor, las sumas y saldos y los resultados se arman sin las ventas sin factura. Antes de mandarle algo al contador, elegí «Sólo oficial». En esa vista, la cuenta por la que entró la plata de una venta sin factura puede no coincidir con la que se ve en Caja y bancos, porque ese cobro no está incluido. El libro de IVA y sus archivos ya salen siempre sin estas ventas.
