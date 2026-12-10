---
titulo: Andreani (envíos con la cuenta PyME de Andreani)
menu: Tienda web › Métodos de envío › Cuenta de Andreani
ruta: /config/envios/andreani
rutas: /config/envios/andreani
permiso: tienda_config
resumen: Conectar la cuenta PyME de Andreani para que la tienda cotice el envío por código postal (a domicilio o a sucursal), dar de alta el envío desde el pedido, imprimir su etiqueta y que el seguimiento se actualice solo.
---

## Para qué sirve

Con la cuenta de Andreani cargada:

- La **tienda web** cotiza el envío de Andreani en el momento, con el código postal del comprador y el peso y las medidas de lo que compra. Puede ser **a domicilio** o **a sucursal** (el comprador elige la sucursal de Andreani donde retira).
- Un pedido que eligió envío por Andreani **se da de alta solo en Andreani apenas queda pagado**. Desde la **ficha del pedido** también se lo da de alta con un botón.
- En una cuenta PyME, **cada envío se paga en el portal de Andreani PyMEs** (Ver envíos › Integraciones). Recién pagado tiene **número de seguimiento** y **etiqueta**.
- El **seguimiento** se lee solo de Andreani cada media hora: el pedido pasa a **Despachado** cuando Andreani lo tiene en camino y a **Entregado** cuando lo entrega.

## Cómo se llega

- [Métodos de envío](/config/envios) › botón **"Cuenta de Andreani"** arriba a la derecha.

## Qué hay en la pantalla

Abre en vista. Arriba a la derecha, **"Probar con Andreani"** y el lápiz; editando, **"Grabar"** y **"Cancelar"**. Si falta algo para dar de alta envíos, un aviso amarillo dice qué. La última prueba queda a la vista (verde si anduvo, rojo con lo que contestó Andreani si no).

- **Cuenta**: **Credencial ID** (sólo dice "Cargada"; nunca se muestra; en edición, vacía deja la que estaba) y el enlace a **Andreani PyMEs ↗**.
- **Contratos**: los modos de entrega que tiene la cuenta (estándar a domicilio, sucursal, Llega hoy, Bigger) con su número de contrato. Los informa Andreani al probar la conexión.
- **De dónde sale**: la dirección de donde salen los paquetes (calle, número, piso, código postal, localidad, provincia), **Remitente** (el nombre que sale en la etiqueta), **Mail**, **Teléfono** y **Sucursal donde lo dejás** (el código de la sucursal de Andreani donde entregás los paquetes; vacío = la que asigna Andreani).
- **Caja estándar**: **Peso (gramos)**, **Largo**, **Ancho** y **Alto (cm)**. De entrada 500 g y 20 × 15 × 10 cm.

## Cómo se hace

### Conectar Andreani

1. En andreani.com, entrá a tu cuenta PyME › **Panel de integraciones** › **WooCommerce** y copiá la **Credencial ID** (si no hay, apretá **"Generar credencial"**).
2. En [Métodos de envío](/config/envios), apretá **"Cuenta de Andreani"**, tocá el lápiz, pegá la credencial, cargá la dirección de origen y apretá **"Grabar"**. La dirección de origen también se pasa a la cuenta de Andreani.
3. Apretá **"Probar con Andreani"**: entra con la credencial, trae los contratos y cotiza una caja estándar a Córdoba capital (CP 5000). Si anduvo, queda en verde con los precios.
4. En [Métodos de envío](/config/envios), creá **"Andreani a domicilio"** y/o **"Andreani a sucursal"** con **"Nuevo método de envío"** y prendelos.

### Despachar un pedido por Andreani

1. Abrí el pedido en [Pedidos](/ventas/pedidos). En el recuadro **"Envío"**, apretá **"🚚 Despachar por Andreani"** y confirmá con **"Sí"**.
2. Corre de fondo; al terminar aparece el cartel con el número de envío de Andreani.
3. Apretá **"Pagar en Andreani PyMEs ↗"** y pagá el envío en el portal de Andreani.
4. Ya pagado, **"↻ Actualizar seguimiento"** trae el número de seguimiento (si no, llega solo en la media hora) y aparece **"🖨 Etiqueta de Andreani"** (abre el PDF en otra pestaña). También sale sola en **"Imprimir etiquetas y hojas"** de [Picking](/deposito/picking), pegada a la hoja de preparación.
5. Mientras no salió, **"Anular"** lo anula en Laucen (pregunta antes). Si ya estaba pagado, anulalo también en el portal de Andreani.

### Ver por dónde anda

En la ficha del pedido, debajo del número de envío, lo que informó Andreani (lo más nuevo arriba). **"↻ Actualizar seguimiento"** lo lee en el momento; si no, se lee solo cada media hora.

## Criterios y reglas

- **El precio**: lo que cotiza Andreani para el código postal del comprador, más el **"Costo $"** del método de envío si tiene (por ejemplo, el embalaje). Si la compra llega al **"Gratis desde $"** del método, o una regla comercial bonifica el envío, es gratis. Si la tienda vende en dólares, se pasa al tipo de cambio del día.
- **El bulto**: todo el pedido va en una sola caja. El peso es la suma del peso de cada producto y el volumen, la suma de sus medidas. Los productos sin peso o sin medidas en su ficha cuentan como la **caja estándar**.
- **Bigger**: si esa caja pasa de 50 kg, tiene un lado de más de 165 cm o los tres lados suman más de 300 cm, va como **Bigger**: cada producto en su propia caja y **sólo a domicilio** (no se ofrece retiro en sucursal).
- **Sin código postal** la tienda muestra "Según código postal" y no deja confirmar hasta que el comprador lo pone. Si Andreani no cotiza ese código postal, la tienda le pide que lo revise o elija otra forma de entrega.
- **Andreani a sucursal**: el comprador elige entre las sucursales de Andreani de su código postal; la sucursal queda en el pedido.
- **El valor declarado** es el total de los productos (sin el envío).
- **Quién recibe**: Andreani pide nombre, apellido, teléfono y DNI de quien recibe. Se toman de la dirección de entrega o del cliente; si sólo hay CUIT de una persona, el DNI sale del CUIT.
- **Alta automática**: cuando un pedido que no es de Mercado Libre y eligió «Andreani a domicilio» o «Andreani a sucursal» queda pagado, el envío se da de alta solo y queda anotado en las **Notas** del pedido. Si Andreani no lo acepta, el motivo queda en las Notas y se hace con el botón.
- **Despachar por Andreani** se ofrece en los pedidos que no son de Mercado Libre, tienen dirección con código postal y todavía no se despacharon: los que eligieron Andreani y, si hay cuenta de Andreani, los que eligieron un envío propio.
- **El contrato**: a domicilio, el de modo **estándar** (o **Bigger** si no entra como paquete); a sucursal, el de modo **sucursal**.
- **Seguimiento automático**: cada media hora, todos los envíos de Andreani de los últimos 60 días que no terminaron. Cuando Andreani lo informa **en camino** (o **listo para retirar**), el envío pasa a **En camino** y el pedido a **Despachado** (se descuenta el stock). Si el pedido estaba Nuevo (sin pagar), no se mueve. Cuando Andreani lo entrega, el pedido pasa a **Entregado**.
- **Anular** sólo se puede antes de que salga. Andreani no anula por sistema los envíos de una cuenta PyME: queda anulado en Laucen, y uno ya pagado se anula en el portal.
- La credencial no se muestra nunca. Si se regenera en el portal de Andreani, la anterior deja de andar: hay que cargar la nueva.

## Preguntas frecuentes

**¿Por qué no tiene etiqueta el envío?**
Porque todavía no se pagó en Andreani PyMEs. Pagalo en el portal (Ver envíos › Integraciones) y apretá **"↻ Actualizar seguimiento"**.

**La tienda no muestra el precio de Andreani.**
Fijate que el comprador haya puesto el código postal, y que **"Probar con Andreani"** dé verde.

**¿Por qué cobra más de lo que esperaba?**
Puede que haya productos sin peso o medidas: cuentan como la caja estándar. Cargales el peso y las medidas en su ficha.
