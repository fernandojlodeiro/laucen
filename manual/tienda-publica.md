---
titulo: La tienda que ve el cliente
menu: Tienda web › Tienda web
ruta: /tienda/[slug]
rutas: /tienda/[slug], /tienda/[slug]/ayuda, /tienda/[slug]/nosotros, /tienda/[slug]/terminos, /tienda/[slug]/privacidad, /tienda/[slug]/arrepentimiento, /tienda/[slug]/buscar, /tienda/[slug]/carrito, /tienda/[slug]/checkout, /tienda/[slug]/cuenta, /tienda/[slug]/cuenta/clave, /tienda/[slug]/familia/[id], /tienda/[slug]/pedido/[codigo], /tienda/[slug]/producto/[id], /tienda/[slug]/[...resto], /tienda/[slug]/categorias
permiso: todos
resumen: Cómo es la tienda web pública (en su dominio propio, ej. daitom.com.ar) que ve el comprador, cómo compra paso a paso y cómo llegan esos pedidos y pagos al sistema.
---

## Para qué sirve

Es la tienda online que ve el cliente final, armada como los grandes marketplaces: buscador, categorías, ofertas, ficha de producto, carrito, compra en un paso, página del pedido y "Mis compras". No pide usuario del sistema: la puede abrir cualquiera.

Todo lo que muestra sale del sistema: los productos y fotos del [catálogo](/catalogo/productos), los precios de la lista de precios del canal de la tienda, el stock de los depósitos de ese canal, las promociones de [Reglas comerciales](/config/reglas), las cuotas de [Cuotas](/config/cuotas), y los envíos, medios de pago, colores y textos de [Tienda web](/config/tienda), [Métodos de envío](/config/envios) y [Medios de pago](/config/medios-pago).

Cada compra crea un **pedido** en [Pedidos](/ventas/pedidos), en el canal de la tienda.

## Cómo se llega

- Por su **dominio propio** (ej. daitom.com.ar), si la tienda tiene uno cargado en [Tienda web](/config/tienda) › Dominios: abre directamente la tienda (sin "/tienda" en la dirección). Los dominios que "redirigen" (ej. www.daitom.com.ar, tiendavirtual.com) llevan solos al principal.
- Desde el panel: la dirección figura en [Tienda web](/config/tienda) ("Dirección de la tienda"). Sin dominio propio, la tienda abre en laucen.com/tienda/<slug>.
- En el dominio de una tienda todo abre la tienda, también /login: el panel se usa desde laucen.com.

## Qué hay en la pantalla

### Encabezado (en todas las páginas)

- La franja con el **logo** (o el nombre de la tienda), el **buscador** grande con sugerencias mientras se escribe, y la **bajada** a la derecha.
- **"Enviar a …"**: muestra la localidad del comprador con cuenta, o el código postal que cargó; si no, "Ingresá tu código postal".
- El menú de **categorías** (hasta tres niveles), y los atajos **Ofertas**, **Más vendidos** y **Ayuda**.
- **"Ingresá"** (o "Hola, <nombre>" si tiene cuenta), **"Mis compras"** y el **carrito** con la cantidad de unidades.
- En el celular, sin logo ni nombre (como en los grandes marketplaces): el **buscador** ocupa la franja, con un menú (Inicio, Ofertas, Más vendidos, Mis compras, Carrito y Ayuda) y el carrito.
- Si la tienda está pausada, un cartel arriba: "La tienda no está tomando pedidos en este momento."
- Si hay WhatsApp cargado, un botón verde flotante abajo a la derecha.

### Pie

Columnas **Ayuda** (Cómo comprar, Envíos y retiros, Medios de pago, Devoluciones y garantía), **Sobre <tienda>** (Sobre nosotros, Términos y condiciones, Política de privacidad, Botón de arrepentimiento), **Mi cuenta** y **Contacto** (mail, WhatsApp, dirección, horario). Abajo, el copyright con la razón social, el CUIT, la condición frente al IVA y el domicilio (de la razón social principal, en [Razones sociales](/config/razones-sociales)), y los enlaces a Defensa del Consumidor, Botón de arrepentimiento y Términos y condiciones.

### Portada

- Los **banners** que pasan solos, de la familia que está al aire ([Banners de la tienda](/config/tienda/carrusel); si no hay ninguno, una franja con el nombre, la bajada y "Ver todos los productos").
- Carruseles: **Destacados** (primero, subiendo sobre el pie de los banners, que se funde con el fondo), **Lo que ya estuviste viendo** (sólo para quien ya entró antes desde ese navegador: los últimos productos que miró, del más reciente al más viejo) y **Novedades** (los que elijas, o los últimos cargados), los dos en [Portada de la tienda](/config/tienda/portada); después **Ofertas**, **Más vendidos** (ventas de todos los canales), la grilla de **Categorías** con foto y **Destacados en …** de las tres categorías con más productos. Las categorías marcadas en Portada de la tienda como "no salen en la portada" quedan afuera de las filas que se arman solas y de la grilla.
- Al pie, cinco **atajos** chicos: Ingresá a tu cuenta / Mis compras, Medios de pago, Envíos (o "Envío gratis desde $ …"), Más vendidos y Ayuda.

### Listados (buscar, categoría, ofertas, más vendidos)

- Título, migas ("Inicio › Categoría › Subcategoría") y la cantidad de resultados.
- A la izquierda, los filtros: **Filtros aplicados** (cada uno con su X), **Envío gratis**, **Categorías**, **Descuentos** ("Con descuento"), **Marca**, **Precio** (tres rangos armados solos y "Mínimo"/"Máximo").
- **"Ordenar por"**: Más relevantes, Menor precio, Mayor precio, Más vendidos. Vista en lista o grilla.
- Cuotas y descuento contado: con el esquema de [Cuotas y descuentos](/config/tienda/financiacion) prendido, debajo del precio va el plan más largo que le toca a su precio y "$ … con transferencia" (u otros medios con descuento).
- Cada tarjeta, como en Mercado Libre: foto, la cucarda arriba del título ("Más vendido", "Última unidad", las cargadas o una automática), el título, el precio de lista tachado con el recuadro verde "N% OFF" a su derecha, el precio grande ("Desde" si las variaciones tienen distinto precio), las cuotas ("6 cuotas sin interés de $ …"), el precio contado en un recuadro verde suave ("$ … con transferencia o débito"), "Hasta 12 cuotas" en los caros y "Promo web $ …" (azul) en los baratos con stock (con el esquema de [Cuotas y descuentos](/config/tienda/financiacion)), **"Llega gratis"** en verde si el precio llega al envío gratis y "Últimas N disponibles" (2 o 3).
- **Comprar sin salir del listado**: debajo de cada producto con una sola opción y stock, la cantidad (− n +, hasta el stock que hay) y el botón **"Agregar al carrito"**. Al apretarlo la foto "vuela" hasta el carrito del encabezado (o de la barra de abajo en el celular), el número del carrito se actualiza, el botón queda un momento en verde "✓ Agregado" y abajo aparece un aviso con **"Ver carrito"** y **"Comprar"**. La página no se mueve: se puede seguir agregando otros. Si lo pedido (sumado a lo que ya está en el carrito) supera lo que hay, no agrega nada y el aviso dice cuántas quedan. Los productos con varias opciones (color, medida…) muestran **"Elegir opción"**, que abre la ficha para elegirla; los de preventa, **"Ver la preventa"**; los sin stock, nada.
- De a 24 productos por página, con "Anterior" / "Siguiente".
- Sin resultados: "No hay publicaciones que coincidan con "…"." con consejos.

### Ficha de producto

- Galería de fotos (las de la variación elegida primero) y, si el producto tiene video (pestaña Fotos de su ficha en el [catálogo](/catalogo/productos)), el video después de la primera foto: en la compu se reproduce solo y sin sonido al elegirlo; en el celular, al deslizar hasta él.
- "Nuevo | +N vendidos", cucardas, "Ver más productos de <marca>", el título, el precio y las cuotas, los botones de cada variación (color, talle…), y "Lo que tenés que saber de este producto".
- La caja de compra: envío ("Envío gratis a domicilio", "Envío a domicilio por $ …" o "Calculamos el costo al finalizar la compra"; "Retirá gratis" si hay retiro), el stock ("Stock disponible", "¡Última disponible!"), **Cantidad** (hasta 30 o el stock), **"Comprar ahora"** y **"Agregar al carrito"**; devolución y garantía si están cargadas.
- "Medios de pago" con las cuotas y los descuentos por medio; con el esquema de [Cuotas y descuentos](/config/tienda/financiacion), el recuadro "Precio según cómo pagues" (cada forma de pago con su precio y su % OFF). (No hay caja de "información del vendedor": la tienda es de una sola empresa, no un marketplace.)
- Abajo: **Lo que ya estuviste viendo** (los otros productos que esa persona miró antes desde ese navegador, si hay), **Productos relacionados** (de la misma categoría, con stock), **Características del producto** y **Descripción**.
- En «Lo que ya estuviste viendo» sólo aparece lo que se puede vender en la web (activo, con precio y con stock).

### Carrito

Las líneas con foto, título, **"Eliminar"**, cantidad con **−** y **+** (el + se apaga cuando no hay más stock), "N disponibles" y el precio. Una barra de "Sumá $ … más para tener envío gratis" o "¡Tu compra tiene envío gratis!". A la derecha, **"Resumen de compra"**: productos, descuentos que ya aplican, envío ("Se calcula en el paso siguiente"), total y **"Finalizar compra"**. Abajo de los productos, el botón **"Seguir comprando más productos"**. Avisa si no alcanza el stock o si algún producto ya no está disponible. Al llegar (después de «Agregar al carrito») la pantalla abre arriba de todo, y el − / + / Eliminar no la mueven.

### Finalizar compra (checkout)

Una sola página con tres bloques y el resumen al costado:

1. **Tus datos**: Nombre y apellido, Mail, **WhatsApp** y DNI o CUIT. Cada campo obligatorio dice **«obligatorio»** chiquito en ámbar a la derecha. El interruptor **«Necesito factura A»** (como en Mercado Libre) cambia el DNI por los datos fiscales: Razón social, CUIT, Condición frente al IVA (responsable inscripto, monotributo o exento) y Provincia del domicilio fiscal (obligatorios; la provincia viene en Córdoba), y calle, localidad y código postal (opcionales). Abajo, **«Prefiero recibir la factura por»** Mail y WhatsApp, las dos tildadas de entrada (en verde: «Podés tildar las dos»).
2. **Entrega**: los métodos de envío activos, cada uno con su costo ("Gratis", "A convenir", "Según provincia"…); los que piden dirección muestran Calle, Número, Piso / depto, Localidad, Provincia, Código postal y Referencia para el envío. Los de OCA se cotizan con el código postal ("Según código postal" mientras no esté) y muestran en cuántos días hábiles llega; con **OCA a sucursal** aparece **"Sucursal de OCA donde lo retirás"** con las sucursales de ese código postal. Andreani aparece como "Próximamente".
3. **Medio de pago**: los medios activos en el orden de Medios de pago (con el esquema de cuotas: Transferencia o efectivo, Tarjeta de débito, Tarjeta de crédito y Mercado Pago), cada uno con su descuento y un resumen chico siempre a la vista (qué incluye). Al elegir uno, su explicación; con Tarjeta de crédito, **«¿En cuántas cuotas?»**: una fila por opción con la cuota grande, el total y «Sin interés», como en Mercado Libre. En el pago con tarjeta sólo se ofrecen las que corresponden: con débito, tarjetas de débito; en cuotas, Visa o Mastercard de crédito (con otra, en cuotas por Mercado Pago); en un pago con crédito, las de crédito.
   Al confirmar, un cartel **«¡Listo, recibimos tu pedido!»** dice adónde lo llevamos (al sitio seguro de Mercado Pago, al pago con tarjeta de Payway o a su pedido) y que no cierre la página.
   **El mail «Recibimos tu pedido»** muestra cada producto a su precio, debajo cada descuento con su nombre y su % («Descuento del 10 % por pagar con Transferencia») y su importe, el envío y el total, como el resumen del checkout. La factura muestra el mismo descuento como bonificación (% Bonif.) en cada línea.
   **Los avisos de la compra** (mails del pedido, factura) van al mail que escribió el comprador, aunque el cliente ya existiera con otro mail (por ejemplo, una empresa que se encuentra por su CUIT).
4. **Notas** (opcional).

El resumen se recalcula solo al cambiar envío, medio o provincia. Botón **"Confirmar compra"** ("Al confirmar se crea tu pedido y te mostramos cómo seguir."). Arriba, "¿Ya tenés cuenta? Ingresá".

### Página del pedido

La abre el link del pedido (por su código, sin necesidad de cuenta):
- "¡Gracias por tu compra!" o "¡Recibimos tu pedido!", el número de pedido, la fecha y el estado en criollo.
- Según el medio: cómo transferir (total e instrucciones, y "Avisanos por WhatsApp cuando transfieras"), cómo pagar en efectivo, el formulario de tarjeta de Payway, o "Reintentar con Mercado Pago" / "¿No llegaste a pagar? Pagá ahora".
- **Seguimiento del envío** (transportista, estado, número de seguimiento, fecha estimada), cuando hay.
- **Detalle**: productos, ahorro ("Ahorraste $ … : ya está aplicado en los precios"), envío, total, medio de pago y dirección de entrega.
- **"¿Querés pagar de otra forma?"** (botón, mientras el pedido de la tienda no está pago, ni en preparación, ni facturado): se abre ahí mismo la lista de formas de pago de la tienda (sin cuenta corriente; efectivo, sólo si retira), con la elegida marcada, y si hay esquema de cuotas, **"Con tarjeta de crédito, en"** con las cuotas y su interés. **"Elegir esta forma de pago"** vuelve a calcular el total con la nueva (descuento de contado, interés de las cuotas, precios de hoy) sin tocar lo reservado. Con Mercado Pago va directo a pagar; con tarjeta, aparece el formulario de la tarjeta; con transferencia o efectivo, cómo pagar, y la reserva vuelve a ser de días desde ese momento. En el historial del pedido queda "El cliente cambió la forma de pago a …".
- **"Descargar en PDF"** (botón, abajo): el pedido en PDF, como el presupuesto (empresa, cliente, productos con foto, total en letras), sin las observaciones internas.
- **"Creá tu cuenta en un clic"**: una contraseña de 8 caracteres o más y **"Crear mi cuenta"**.

El mismo link abre también un **pedido cargado a mano** (el que le llega al cliente en los avisos del seguimiento): ve el detalle, los datos para transferir si eligió transferencia y el PDF; la forma de pago no se cambia desde ahí (los precios fueron pactados).

### Mi cuenta

Sin sesión: **"Ingresá tu mail y contraseña"** con **"Ingresar"**, **"Olvidé mi contraseña"** y **"Crear cuenta"** (y "Seguir sin cuenta" si venía del checkout).

- **"Crear cuenta"** (sin haber comprado): **"Nombre y apellido"**, **"Mail"** y **"Contraseña (8 caracteres o más)"** → **"Crear cuenta"**. Dice **"Revisá tu mail"**: le llega «Confirmá tu mail para crear tu cuenta en …» con el botón **"Confirmar mi mail"** (vale 24 horas). Al tocarlo se crea la cuenta (atada al cliente que ya tenga ese mail, o a uno nuevo), queda adentro y le llega el mail de bienvenida. Sin confirmar no se crea nada.
- **"Olvidé mi contraseña"**: el mail de la cuenta → **"Mandarme el link"**. Le llega «Cambiá tu contraseña de …» con **"Elegir una contraseña nueva"** (vale una hora y se usa una vez): la nueva dos veces → **"Guardar y entrar"**.
- Si alguien pide crear una cuenta con un mail que ya tiene cuenta, le llega el mail para cambiar la contraseña. La pantalla dice siempre lo mismo, tenga o no cuenta ese mail (así nadie averigua qué mails están registrados).
- Los dos formularios tienen el control antibot y un tope por hora y por día (mandan mails). Con sesión: "Hola, <nombre>", **"Salir"** y **Mis pedidos** (número, fecha, unidades, total y estado; cada uno lleva a su página).

### Ayuda

"¿Con qué podemos ayudarte?": **Cómo comprar**, **Envíos y retiros**, **Medios de pago**, **Devoluciones y garantía** (si están cargadas) y **Contacto**.

### Páginas institucionales y legales

Se llega desde el pie de la tienda (columna **"Sobre <tienda>"** y la línea de abajo):

- **Sobre nosotros**: el texto que la tienda carga en [Tienda web](/config/tienda) (campo "Sobre nosotros"); sin texto, una presentación general. Siempre muestra los datos de quién vende (razón social, CUIT, domicilio, mail) y el horario.
- **Términos y condiciones**: quién vende, precios y stock, cómo se compra, medios de pago, facturación, envíos, **derecho de arrepentimiento (10 días corridos)**, devoluciones y garantía (con lo cargado en Tienda web, o la garantía legal si no hay), propiedad intelectual, responsabilidad, ley aplicable y defensa del consumidor.
- **Política de privacidad**: datos que se recolectan, para qué, con quién se comparten, derechos del titular (Ley 25.326) y cookies.
- **Botón de arrepentimiento**: el comprador pide revocar la compra; se abre un mail (o un WhatsApp) a la tienda con el asunto y los datos a completar.
- El pie también lleva el cartel **"Defensa de las y los Consumidores. Para reclamos ingresá acá"** (enlace al organismo oficial), obligatorio para los comercios.

Los datos del vendedor salen de la **razón social principal** (ver [Razones sociales](/config/razones-sociales)). Los textos legales son un modelo general para comercio electrónico en Argentina: conviene que los revise quien asesora legalmente a la empresa.

## Cómo se hace

### Cómo compra un cliente (para explicárselo)

1. Busca el producto con el buscador o por categorías.
2. En la ficha elige la variante y la cantidad y toca **"Comprar ahora"** (va directo a finalizar) o **"Agregar al carrito"**.
3. En el carrito toca **"Finalizar compra"**.
4. Completa sus datos, cómo lo recibe y cómo paga, y toca **"Confirmar compra"**. No hace falta tener cuenta.
5. Según el medio: Mercado Pago lo lleva a pagar ahí; Payway le pide la tarjeta en la página del pedido; transferencia y efectivo le muestran las instrucciones.
6. Queda en la página de su pedido, con el número y el estado. Ahí puede crear su cuenta en un clic.

### Seguir un pedido de la tienda desde el panel

1. Abrí [Pedidos](/ventas/pedidos) y filtrá por el canal de la tienda.
2. El pedido aparece con el número que vio el cliente (#N), sus líneas, el envío y el medio de pago.
3. Si pagó por **transferencia**, cuando la veas acreditada apretá en el pedido **"Confirmar pago de $ …"**: pasa a pagado.
   Si el cliente te mandó el comprobante, guardalo en el pedido con **"📎 Subir comprobante de pago"** (foto o PDF, hasta 20 MB; el botón aparece sólo mientras el cobro no está registrado): Laucen lo lee, busca la transferencia en Mercado Pago y, si cierra, registra el pago solo (ver [Pedidos](/ventas/pedidos)); queda en la operación del pedido, como "Comprobante de pago:", con un link para verlo y un tacho para borrarlo. Se guarda en un lugar privado: sólo lo ven los usuarios del sistema.
4. Si es **efectivo al retirar**, ya entró en picking; al entregarlo se usa **"Cliente presente: retira y paga"** (cobra, entrega y factura).

### El cliente dice que pagó con Mercado Pago pero el pedido sigue pendiente

Mercado Pago avisa solo cuando aprueba el pago; puede tardar unos minutos. Si el pago no se completó, el cliente ve "El pago no se completó" y puede usar **"Reintentar con Mercado Pago"** en la página de su pedido.

## Criterios y reglas

- **La pestaña del navegador dice siempre el nombre de la tienda** (por ejemplo "Daitom") en todas sus páginas, con su logo como ícono. Sale de [Tienda web](/config/tienda): el nombre de la tienda (si está vacío, el del canal) y el logo; cada tienda muestra el suyo.
### Qué productos se muestran

- **Publicación automática**: en la Web minorista, una variación se publica sola apenas tiene precio de lista (mayor que cero) y stock en el canal (salvo que alguien la haya apagado a mano en la ficha del producto).
- **Precio cero**: una variación con precio cero o sin precio en la lista del canal nunca se muestra ni se puede comprar en la tienda, aunque esté publicada y tenga stock. Aparece sola apenas se le carga un precio.
- **La web es un canal más**: un producto se ve en la tienda sólo si está **publicado en ese canal web** (el interruptor "Publicado en Web minorista" de la pestaña Publicaciones de su ficha en [Productos](/catalogo/productos)). Además tiene que estar **activo**, tener alguna **variación activa** y esa variación tiene que tener **precio en la lista de precios del canal**. Sin precio en esa lista, no aparece aunque esté publicado.
- El precio que se muestra en los listados es el **más bajo** de sus variaciones ("Desde" si varían).
- **Reglas fijas de la web**: jamás aparece un producto inactivo, sin precio o sin stock — ni en los listados, ni en la ficha abierta por link directo (da "no encontrado"), ni en los catálogos de Google y Meta. No hay configuración que lo cambie.
- **Stock** = el disponible del canal de la tienda (la suma de sus depósitos activos).
- **"Ofertas"** = productos cuyo precio de venta es menor que el de lista.
- **"Más vendidos"**: por unidades vendidas en todos los pedidos (salvo cancelados y devueltos). La etiqueta "Más vendido" la llevan los 10 que más vendieron, con un mínimo de 3 unidades.
- **"Novedades"**: los productos más nuevos con stock.
- **Categorías**: sólo las que tienen productos en la tienda (contando sus subcategorías). Elegir una categoría incluye sus subcategorías.
- **Buscador**: busca todas las palabras en el título, la marca o los SKU, sin importar acentos ni mayúsculas. Ordenando por "Más relevantes", primero los títulos que empiezan con lo buscado, después los que lo contienen.
- **Cucardas**: las vigentes hoy del producto y las de su categoría (y categorías de más arriba). Además:
  - **"Última unidad"** (roja) cuando queda una sola en stock para la tienda.
  - **Automáticas**: a un producto sin cucarda cargada y que no es "Más vendido" le toca, a uno de cada tres más o menos, **"Oferta imperdible"** (sólo si tiene descuento) o **"Recomendado"**. Sale sola del número del producto, así que siempre es la misma para el mismo producto. Ninguna automática dice algo que no sea cierto (nada de "últimas N" o "más vendido" inventados). Para que un producto lleve otra, cargale una cucarda en [Cucardas](/catalogo/cucardas): la cargada reemplaza a la automática.
- **"Llega gratis"**: cuando el precio llega al menor "Gratis desde $" de los métodos de envío activos (tarifa fija, por provincia u OCA). Con OCA es envío gratis a todo el país desde ese monto.
- **Cuotas**: las del producto; si no tiene, las de su categoría más cercana. Se muestra el mejor plan sin interés; si no hay, el de más cuotas.
- **Copia del catálogo**: los listados, la portada y el buscador usan una copia que se renueva cada 60 segundos. La ficha, el carrito y el checkout calculan **en vivo**.

### Carrito y precios

- El carrito vive en el navegador del comprador (dura 30 días; hasta 60 productos distintos y 999 unidades de cada uno). Los precios no se guardan: se recalculan cada vez.
- **No se puede agregar más de lo disponible**: "Ese producto está sin stock.", "Queda 1 sola unidad." o "Quedan N unidades y ya tenés N en el carrito".
- Con la tienda pausada no se puede agregar al carrito ni comprar.
- **Cómo se calcula el total** (la misma cuenta en el carrito, el checkout y el pedido):
  1. Cada línea a su **precio de venta** de la lista del canal (con el descuento propio del producto, si tiene).
  2. Las **reglas comerciales** activas y vigentes (por cantidad mínima, monto mínimo o medio de pago), en orden de prioridad. Una regla no acumulable no se suma a otras.
  3. El **descuento o recargo del medio de pago**, sobre lo que quedó.
  4. El **envío**, según el método y la provincia; gratis si los productos llegan al "Gratis desde" del método o si una regla bonifica el envío. Para el "Gratis desde" se mira lo que se compra **antes de los descuentos por la forma de pago** (el del medio de pago y las reglas por medio de pago) y sin el interés de las cuotas: si una compra llega al monto, pagar por transferencia o débito con descuento no le hace perder el envío gratis.
- Los descuentos quedan **ya aplicados en el precio de cada línea** del pedido (por eso en la página del pedido dice "ya está aplicado en los precios").
- **De dónde salen los precios de los listados**: el precio de cada producto (venta, tachado, % OFF, promo web y stock) queda calculado y guardado, así los listados, la portada y los catálogos de Google y Meta abren al instante con cualquier cantidad de productos. Se recalcula solo, en segundos, cada vez que cambia algo que lo mueve: su precio, su stock (o el de los componentes de un kit), el producto, sus publicaciones de Mercado Libre, la lista de precios, el dólar, las comisiones y cargos de Mercado Libre, las reglas de tachado, las categorías o los depósitos. Cuando cambia algo general (por ejemplo, un porcentaje de toda la lista), primero se recalculan los productos activos y después el resto. A la medianoche se recalcula todo (por los precios con fecha y el dólar del día).
- **Lo que se cobra siempre se calcula en el momento**: la ficha del producto, el carrito, el checkout y el pedido no usan lo guardado, hacen la cuenta en vivo.
- **Control**: cada 10 minutos se compara una muestra de lo guardado contra la cuenta en vivo, y una vez por día todo. Si algo no coincide, se corrige en el acto y queda anotado para encontrar la causa.

### Al confirmar la compra

- Se vuelve a calcular todo con los precios y el stock **del momento**. Si no alcanza el stock: "No alcanza el stock: … Ajustá las cantidades."
- Hace falta nombre y un mail válido; con un método que no es retiro ni a convenir, calle, localidad y provincia.
- Un **DNI o CUIT de 11 dígitos** se toma como CUIT. Con «Necesito factura A», los datos fiscales quedan en el cliente (y el domicilio fiscal como su dirección «Fiscal»; la de entrega, como «Envío»).
- **El WhatsApp** del comprador queda como su WhatsApp en la ficha del cliente, y lo que tildó en «Prefiero recibir la factura por» como sus casillas «Factura por mail» y «Enviarle la factura por WhatsApp»: la factura le llega por donde eligió (por WhatsApp, cuando el WhatsApp de la tienda esté conectado).
- Se crea el **pedido** en el canal de la tienda, en estado **nuevo**, con un **código** de seguimiento secreto (el de la dirección de la página del pedido). Si el comprador tiene cuenta, el pedido queda en su cliente; si no, se crea o se reconoce el cliente con sus datos.
- Se vacía el carrito.
- **Según el medio de pago**:
  - **Mercado Pago**: pago pendiente; se lo manda a Mercado Pago. Cuando Mercado Pago avisa que lo aprobó, el pago queda aprobado y el pedido pasa a **pagado** (y ahí reserva el stock). Si se rechaza, el pedido sigue nuevo y puede reintentar.
  - **Payway**: pago pendiente; paga con la tarjeta en la página del pedido. Las cuotas permitidas son las que comparten todos los productos del pedido. Aprobado → **pagado**.
  - **Transferencia**: pago **pendiente** hasta que alguien lo confirma a mano en el pedido.
  - **Efectivo**: pago **«A cobrar»**: el pedido reserva el stock al crearse y entra en picking sin esperar el pago; el cobro se confirma al entregarlo, y recién ahí se factura.
  - **Cuenta corriente / a convenir**: sólo para clientes con cuenta en la tienda marcados con cuenta corriente. Pago "a convenir": también reserva y entra en picking enseguida; se factura como siempre.
- Cuando un pedido reserva o vende stock, se le avisa a Mercado Libre el stock nuevo de esos productos (si el canal de ML tiene prendido "Laucen manda el stock").

### Estados que ve el comprador

Cancelado, Devuelto, Entregado, **En camino** (despachado), **Listo para retirar** / **Listo para enviar** (preparado), **En preparación**, **Pagado**, **Recibido** (a convenir), **Recibido · lo pagás al retirar** (efectivo, retirando en el local), **Recibido · esperamos tu transferencia o tu pago en el local** (un medio de transferencia o efectivo, retirando en el local), **Recibido · esperando tu transferencia** (transferencia con envío) y **Pendiente de pago**.

Con transferencia, la página del pedido dice qué hacer: si retira en el local, «Aguardamos tu transferencia: cuando la hagas, mandanos el comprobante por WhatsApp. Si preferís pagar en efectivo, te esperamos en el local»; si va por envío, que se espera la transferencia y que, apenas se acredite, se prepara y se despacha. El botón verde es «Mandanos el comprobante por WhatsApp». Las instrucciones que se cargan en el medio de pago se muestran (en la página y en el mail) sólo cuando se retira en el local; con envío no aparecen.

### Cuentas de los compradores

- Son cuentas de la tienda, **no usuarios del sistema**: no entran al panel.
- Se crean "en un clic" desde la página del pedido, poniendo una contraseña de 8 caracteres o más; el mail y los datos salen del pedido. No puede haber dos cuentas con el mismo mail.
- La sesión dura 60 días en ese navegador.
- Con cuenta, el checkout viene precargado con sus datos y su dirección principal, y en "Mis pedidos" ve los pedidos de esa tienda.
- No hay hoy un "olvidé mi contraseña" en la tienda.

### Otros

- El código postal de "Enviar a …" se guarda en el navegador un año y precarga el del checkout.
- La página del pedido no aparece en buscadores.
- Catálogos para publicidad (Google, Meta, TikTok) en …/feeds/google.xml, meta.xml y tiktok.xml, y las etiquetas que miden las ventas: ver [Publicidad](/config/tienda/medicion).

### En el celular
- **El encabezado** (buscador, menú y carrito) queda pegado arriba: se esconde al bajar por la página y vuelve ni bien se sube un poco, como en Mercado Libre. «Enviar a…» va en un solo renglón chico.
- **La barra de abajo**, fija: **Inicio**, **Categorías** (la lista de categorías con sus subcategorías), **Ofertas**, **Carrito** (con la cantidad) y **Mi cuenta**. En la compu no está: todo eso va en el encabezado.

### Las tarjetas de producto
- El título ocupa hasta **tres renglones** (para que se vea el modelo).
- Un producto con **video** (pestaña Fotos de su ficha): en el celular, el video arranca solo y sin sonido en la tarjeta cuando queda bien a la vista, y se frena al salir; en la compu, al pasar el mouse. Hasta entonces se ve la foto con un ▶ chico. Con ahorro de datos o «menos movimiento» en el teléfono, sólo la foto.
- El «% OFF» va a la derecha del precio tachado; si en el celular no entra en un renglón, va «47%» arriba de «OFF», centrado en un cuadradito.
- **Promo web $ …** (cucarda azul): en los productos de menos de $ 33.000 con stock suficiente, lo que se les descuenta del cargo fijo de Mercado Libre (ver [Cuotas y descuentos](/config/tienda/financiacion)).

### La tienda ante los buscadores (Google)
- **Cada página con su título**: la ficha de un producto se llama «<título del producto> | <marca>», una categoría «<categoría> | <marca>»; la portada, el nombre de la marca. La marca es la del dominio por donde se entró. Al compartir el link de una ficha sale su foto principal.
- **robots.txt** propio en cada dominio: los buscadores recorren todo lo público, y no el carrito, el pago, la cuenta, los pedidos ni las búsquedas. Apunta al sitemap del mismo dominio.
- **sitemap.xml** en cada dominio: la portada, las categorías con productos y las fichas de los productos publicados con stock, con su fecha de última modificación (más Ayuda y Sobre nosotros). En un dominio de otra marca que le dice a Google que es el principal (ver [Tienda web](/config/tienda)), sale vacío.
- **Canonical**: cada página le dice a Google cuál es su dirección «oficial»: ella misma en el dominio principal; en uno de otra marca, la misma página en el principal (se puede apagar por dominio).
- **Página no encontrada**: cualquier dirección que no existe muestra la página de la tienda («No encontramos esta página», con «Ir a la tienda» y «Ver todos los productos»), con la marca del dominio. Nunca la del sistema.
- **Datos para Google**: la portada dice quién es la tienda (nombre, dirección, logo) y cómo se busca en ella; cada ficha, el producto con su precio (ver [Publicidad](/config/tienda/medicion)).

### Preventa

- Un producto sin stock que viene en una [orden de compra](/compras/ordenes) publicada en la web se muestra igual, con la marca **Preventa · llega aprox. el dd/mm**, el precio de preventa y el cupo como disponible. Es la única excepción a «sin stock no se muestra».
- En el checkout, si toda la compra es de preventa, el cliente elige **pagar todo** o **una seña** (el % de [Preventas › Configuración](/ventas/preventas?ver=config)); el resto se paga cuando llega. Con productos en stock y en preventa, la compra se parte en dos pedidos que se pagan juntos. Productos que llegan en fechas distintas van en compras separadas.
- La página del pedido muestra la preventa, la seña cobrada y el saldo. Cuando llega, le llega un mail con el enlace para pagar el saldo.

## Preguntas frecuentes

**¿El cliente necesita cuenta para comprar?**
No. Puede crearla después, en un clic, desde la página de su pedido.

**¿Dónde veo los pedidos de la tienda?**
En [Pedidos](/ventas/pedidos), en el canal de la tienda.

**Un cliente pagó por transferencia. ¿Qué hago?**
Cuando la veas acreditada, abrí el pedido y apretá "Confirmar pago de $ …".

**¿Por qué un producto no aparece en la tienda?**
Puede estar inactivo, no tener precio en la lista de precios del canal de la tienda, o estar sin stock.

**¿Por qué el precio de la tienda es distinto al de Mercado Libre?**
Porque la tienda usa la lista de precios de su propio canal (ver [Canales](/config/canales)).

**¿La compra en efectivo reserva el stock?**
Sí: el pedido «A cobrar» reserva al crearse y entra en picking sin esperar el pago.

**¿Cada cuánto se actualizan precios y stock en la tienda?**
En la ficha, el carrito y el checkout, en vivo; en los listados y la portada, hasta un minuto de demora.

**El cliente olvidó su contraseña de la tienda.**
Hoy no hay recuperación en la tienda: puede comprar sin cuenta igual.

**¿Puedo entrar al panel desde el dominio de la tienda?**
No: en el dominio de la tienda todo abre la tienda. El panel se usa desde laucen.com.

**Entro por un dominio y dice "Este dominio todavía no está configurado".**
El dominio apunta a Laucen, pero ninguna tienda lo tiene cargado. Cargalo en [Tienda web](/config/tienda) › Dominios.

## Relacionado

- [Tienda web](/config/tienda)
- [Métodos de envío](/config/envios)
- [Medios de pago](/config/medios-pago)
- [Reglas comerciales](/config/reglas)
- [Cuotas](/config/cuotas)
- [Pedidos](/ventas/pedidos)
- [Picking](/deposito/picking)
- [Canales](/config/canales)
- [Productos](/catalogo/productos)
