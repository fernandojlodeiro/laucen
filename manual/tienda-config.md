---
titulo: Tienda web, métodos de envío y medios de pago
menu: Tienda web › Tienda web
ruta: /config/tienda
rutas: /config/tienda, /config/envios, /config/medios-pago, /dominio-no-configurado
permiso: tienda_config
resumen: Configurar lo que ve el comprador en la tienda web (nombre, dirección, dominio propio, colores, logo, textos y contacto), los métodos de envío con sus costos y los medios de pago con sus descuentos y credenciales.
---

## Para qué sirve

Son las tres pantallas que arman la tienda web pública:

- **Tienda web** ([/config/tienda](/config/tienda)): cómo se ve la tienda, qué datos de contacto muestra y con qué **dominio propio** abre (ej. daitom.com.ar). Permiso «Tienda web»; los dominios, además, «Configurar dominios de la tienda».
- **Métodos de envío** ([/config/envios](/config/envios)): cómo le llega el pedido al comprador y cuánto cuesta. Permiso «Tienda web».
- **Medios de pago** ([/config/medios-pago](/config/medios-pago)): cómo puede pagar el comprador, con qué descuento o recargo, y las credenciales de Mercado Pago y Payway. Permiso «Medios de pago».

Lo que NO está acá y se cambia en [Canales](/config/canales): si la tienda está activa o pausada, con qué lista de precios vende y de qué depósitos toma el stock. Los productos de las filas **Destacados** y **Novedades** de la portada se eligen en [Portada de la tienda](/config/tienda/portada). Las promociones (reglas comerciales) y las cuotas tienen sus propias pantallas: [Reglas comerciales](/config/reglas) y [Cuotas](/config/cuotas).

## Cómo se llega

- Menú **Tienda web › Tienda web**, **Tienda web › Métodos de envío** y **Tienda web › Medios de pago**.

## Qué hay en la pantalla

### Tienda web

Si todavía no hay tienda: "Todavía no hay ninguna tienda web (un canal tipo Web minorista)." y el botón **"Crear la tienda web"** ("Se crea pausada, con la lista de precios "Web minorista" si existe.").

Con tienda, una caja de datos que no se editan acá:
- **Dirección de la tienda**: el enlace a la tienda pública: su dominio principal si ya anda (con certificado), ej. https://daitom.com.ar; si no, laucen.com/tienda/slug. Si el dominio principal todavía no tiene certificado, avisa que la dirección pasa a ser ésa cuando lo tenga.
- **Estado**: "Activa: toma pedidos" o "Pausada: no toma pedidos", con el enlace "Cambiarlo en Canales".
- **Lista de precios** (en rojo "Sin lista" si no tiene), con el enlace "Cambiarla en Configuración → Canales".
- **Feed para Meta (Facebook / Instagram)**: la dirección del feed ("…/feed.xml"). Los catálogos de Google, Meta y TikTok (y la medición de ventas) están en [Publicidad](/config/tienda/medicion).
- **Vende el stock de**: los depósitos del canal (en rojo "Ningún depósito: elegilos en Canales").

Debajo, la ficha de la tienda, que abre en **modo vista**. Se edita con el **lápiz arriba a la derecha** (con una sola tienda, al lado del título de la pantalla; con varias, en el título de cada una); en edición aparecen **"Grabar"** y **"Cancelar"**. Campos:

- **Nombre que ve el comprador**
- **Dirección (slug)**: minúsculas, números y guiones; la tienda queda en …/tienda/slug.
- Cinco colores, cada uno con "el de siempre" de referencia: **Color de la marca** (la franja de arriba), **Texto sobre la marca** (links e íconos de la franja), **Botones y links** ("Comprar ahora", links, elegido), **Ofertas y envío gratis** (% OFF, cuotas sin interés, envío gratis), **Fondo de la página** (detrás de las tarjetas).
- **Productos sin stock**: nunca se muestran (tampoco los inactivos ni los sin precio). Es una regla fija de la web, no se configura.
- **Logo**. Los banners (las imágenes grandes de arriba de la portada) se cargan en [Banners de la tienda](/config/tienda/carrusel).
- **Bajada (el texto de la portada sin banners)**: ej. "Envíos a todo el país".
- **Devoluciones (lo que ve el comprador en la ficha y en Ayuda)** y **Garantía**: textos largos; también salen en Términos y condiciones.
- **Sobre nosotros**: el texto de la página "Sobre nosotros" del pie de la tienda (párrafos separados por una línea en blanco). Vacío, se muestra una presentación general.
- **WhatsApp**: formato internacional, sin "+" ni espacios: 54 9, la característica sin 0 y el número sin 15.
- **Mail**, **Dirección del local**, **Horario** (ej. "Lun a vie de 9 a 18").

Justo debajo de esa caja (antes de la ficha), la sección **Dominios (N)**, con el botón **"Nuevo dominio"** al lado del título (sólo con el permiso «Configurar dominios de la tienda»). Sin dominios: "Sin dominio propio: la tienda abre en …/tienda/slug.". Con dominios, una tabla:
- **Dominio** (se toca para abrirlo), **Tipo** ("Principal", "Otra marca: <nombre>" con su logo y su interruptor **"Para Google es <dominio principal>"**, o "Redirige a …"), **Estado** ("Sin conectar a Vercel", "Esperando DNS", "Verificado (falta el certificado)" o "Con certificado: anda"; debajo, en rojo, si algo falló), **Registros DNS a cargar** (tipo, nombre y valor de cada registro; "—" cuando ya anda), **Revisado** (la última vez que se le preguntó a Vercel).
- Al final de cada fila, **"Verificar"** (vuelve a preguntarle a Vercel; no aparece si ya anda) y el tacho ("¿Borrar?" Sí / No).
- En cada dominio que no es el principal, un **lápiz** a la derecha: abre debajo de la fila sus datos para cambiarlo (que redirija, y a cuál, o que sea otra marca, con sus datos); **"Grabar"** y **"Cancelar"** quedan en el lugar del lápiz.
- Si falta la llave de Vercel, arriba de la tabla: "Falta la llave de Vercel: los dominios quedan anotados, pero no se conectan hasta que esté."

### Métodos de envío

Arriba a la derecha, **"Cuenta de OCA"**, **"Descargar Excel"** y **"Nuevo método de envío"**. Buscador **"Buscar método de envío"** (en todos sus datos: N.º, nombre, tipo, provincias de las tarifas, plazo e instrucciones).

Columnas (se ordenan tocando el título; de entrada por **Orden**): **Nombre**, **Tipo**, **Activo** (un interruptor Sí/No), **Costo** ("Sin cargo" para retiro, "A convenir", "N provincias · resto $ …" para por provincia, o el importe), **Gratis desde** ("Nunca", el importe, o "—" para retiro y a convenir), **Plazo**, **Instrucciones**, **Seguimiento** ("Automático" o "Manual"), **Orden**, y el lápiz y el tacho ("¿Borrar?").

Tipos: **Retiro en el local**, **Tarifa fija**, **Por provincia**, **A convenir**, **OCA a domicilio** y **OCA a sucursal** (cotizan con la cuenta de OCA: botón **"Cuenta de OCA"** arriba a la derecha, ver [OCA](/config/envios/oca)), **Andreani a domicilio** y **Andreani a sucursal** (cotizan con la cuenta de Andreani: botón **"Cuenta de Andreani"**, ver [Andreani](/config/envios/andreani)). En los de OCA, la columna Costo dice "Lo que cotiza OCA" (o "Lo de OCA + $ …" si tiene Costo $); en los de Andreani, lo mismo con Andreani.

Al editar una fila (lápiz): Nombre, Tipo, **Costo $**, **Gratis desde $** (vacío = "nunca"), **Plazo**, **Instrucciones**, **Orden**, **"Seguimiento del envío"**, y el desplegable **"Tarifas por provincia (para el tipo "Por provincia")"** con un campo por cada una de las 24 provincias y **"Resto del país"**. Botones **"Guardar"** y **"Cancelar"**.

### Medios de pago

Una tabla con los cinco medios, siempre los mismos (no se agregan ni se borran): **Mercado Pago**, **Tarjeta (Payway)**, **Transferencia bancaria**, **Efectivo**, **Cuenta corriente / a convenir**. Columnas: **Medio** (con su ayuda), **Activo** (interruptor Sí/No), **Descuento** ("—", el porcentaje, o "recargo N %"), **Lo que ve el comprador** (el aviso del pago, las cuentas para transferir y las instrucciones), **Orden**, y el lápiz.

Al editar (lápiz): **Nombre que ve el comprador**, **Descuento %**, **Orden**, **Aviso en el pago** (lo que lee el comprador al elegirlo en el pago; vacío, el texto de fábrica), **Instrucciones** (en la página del pedido y, en transferencia, en el mail) y, en transferencia, **Cuentas para transferir**: un renglón por cuenta con banco o billetera, alias, CBU o CVU, titular y CUIT. Las cuentas van en el mail de "Recibimos tu pedido" y en la página del pedido, debajo del **total a transferir bien grande**, con el alias destacado. Ayuda: "Descuento negativo = recargo (ej. -10 = 10 % más caro)." Botones **"Guardar"** y **"Cancelar"**.

Abajo, **Credenciales** ("Nunca se muestran enteras. Se cambian con el lápiz de cada una: escribí la nueva; un campo vacío deja la que estaba."):
- **Mercado Pago**: **Access token de producción** y **Public key**. Se muestran sólo como "cargada" o "sin cargar". Al guardar el access token, en [Caja y bancos](/administracion/tesoreria) aparece sola la cuenta **"Mercado Pago — Tienda web"** (con su cuenta contable propia), si no estaba.
- **Payway (tarjetas)**: **Llave pública**, **Llave privada**, **Site id** ("cargada"/"sin cargar") y **Ambiente** ("Prueba (sandbox)" o "Producción").
Cada caja tiene su lápiz y, en edición, "Grabar" y "Cancelar".

## Cómo se hace

### Crear la tienda web

1. En [Tienda web](/config/tienda), apretá **"Crear la tienda web"**.
2. Se crea un canal "Tienda web", tipo Web minorista, **pausado**, con la lista "Web minorista" si existe ("Tienda creada (pausada). Completá los datos y activala en Canales.").
3. Completá la ficha (siguiente tarea).
4. En [Canales](/config/canales): elegí la lista de precios si no la tomó, agregá los depósitos de los que vende y, cuando esté lista, pasala a **Activo**.

### Cambiar cómo se ve la tienda

1. Apretá el **lápiz** arriba a la derecha.
2. Cambiá nombre, colores, logo, bajada, textos de devoluciones y garantía, contacto.
3. **"Grabar"**. Aparece "Guardado."

Errores típicos:
- "Poné el nombre que ve el comprador." / "Poné la dirección de la tienda (el slug)."
- "La dirección sólo lleva minúsculas, números y guiones (ej. mi-tienda)."
- "La dirección "…" ya la usa otra tienda. Elegí otra."
- "El WhatsApp va en formato internacional, sólo números (ej. 5493511234567)."
- "El mail no parece válido."

### Conectar un dominio propio a la tienda

1. Comprá el dominio (en NIC Argentina, GoDaddy, Cloudflare, donde sea).
2. En [Tienda web](/config/tienda), sección **Dominios**, apretá **"Nuevo dominio"**.
3. Escribí el dominio sin https:// (ej. mitienda.com.ar), dejá **"Principal (abre la tienda)"** y apretá **"Crear"**. Laucen lo agrega en Vercel (el servidor donde corre) y muestra los registros DNS que hay que cargar.
4. Entrá al lugar donde manejás el DNS del dominio (Cloudflare, DonWeb, NIC…) y cargá esos registros tal cual:
   - Para el dominio "pelado" (mitienda.com.ar): un registro **A**, nombre **@**, con la dirección IP que muestra la tabla.
   - Para un subdominio (www.mitienda.com.ar): un **CNAME**, nombre **www**, con el valor que muestra la tabla.
   - Si aparece un **TXT** (pasa cuando el dominio estuvo en otra cuenta de Vercel), cargalo también: es para demostrar que el dominio es tuyo.
   - En Cloudflare, con la nube gris (sin proxy).
   - Si el dominio tiene correo, no toques sus registros MX.
5. Esperá: el DNS tarda de minutos a unas horas en propagarse (si cambiaste los nameservers, hasta 24-48 horas). Apretá **"Verificar"** cada tanto.
6. Cuando el estado dice **"Con certificado: anda"**, la tienda ya abre en ese dominio.
7. Para que también ande con www (o con otro dominio tuyo): **"Nuevo dominio"** → www.mitienda.com.ar → **"Redirige"** (a: el principal) → **"Crear"**, y cargá su registro. Quien entre por ahí termina en el principal.

### Que Google tome una marca como un sitio aparte
Cada dominio de otra marca muestra el mismo catálogo que el principal. De fábrica, sus páginas le dicen a Google que son las mismas del dominio principal (el «canonical»), para que no las tome como copias y junte todo en el principal: la marca se sigue viendo con su nombre, pero en Google aparece el principal. Para posicionar esa marca por separado, apagá su interruptor **"Para Google es <dominio principal>"** en **Dominios**.

### Abrir la tienda con otra marca (otro nombre y logo)

Sirve para vender lo mismo bajo dos nombres: un dominio de "otra marca" abre **la misma tienda** (los mismos productos, precios, stock, carrito y pedidos) pero con su propio **nombre, logo, colores de la franja, banners y mail** (los banners, en [Banners de la tienda](/config/tienda/carrusel), eligiendo esa marca en «Se ve en»).

1. En **Dominios**, **"Nuevo dominio"** → el dominio de la otra marca (ej. otramarca.com.ar) → **"Otra marca"**, escribí su nombre en **"Si es otra marca: su nombre"** → **"Crear"**, y cargá sus registros DNS como en un principal.
2. Apretá el **lápiz** de esa fila y cargá el **logo** (sin logo se ve el nombre escrito), y si querés los **colores de la franja** (tildá "Propio"; sin tildar, los de la tienda) y el **mail** (vacío: el de la tienda con el dominio de la marca, ej. hola@mitienda.com.ar visto desde otramarca.com.ar → hola@otramarca.com.ar). **"Grabar"**.
3. El www de esa marca: **"Nuevo dominio"** → www.otramarca.com.ar → **"Redirige"**, y en **"Si redirige: a"** elegí otramarca.com.ar.

Quien entra por ese dominio ve esa marca en todas las páginas (también en la pestaña del navegador), y sigue en ese dominio al pagar: la vuelta de Mercado Pago y el link de seguimiento del pedido van a ese dominio, y el WhatsApp que se le manda desde el pedido usa ese nombre. El nombre y el mail de la marca también salen en las páginas legales (términos, privacidad, arrepentimiento, sobre nosotros). Lo demás (textos de ayuda, devoluciones, garantía, WhatsApp de contacto, dirección, horario y los datos fiscales del pie) es el de la tienda.

Para cambiar un dominio entre "redirige" y "otra marca", lápiz de la fila → elegí el tipo → **"Grabar"**. Al grabar, Laucen acomoda en Vercel las redirecciones de todos los dominios de la tienda.

Errores típicos:
- "Escribí un dominio válido, sin https:// (ej. mitienda.com.ar)."
- "Ese dominio ya está cargado." / "Ese dominio ya lo usa otra organización."
- "Ese dominio es del sistema: no se puede usar para una tienda." (laucen.com y los suyos).
- "La tienda ya tiene dominio principal (…). Para cambiarlo, borralo primero."
- "Primero cargá el dominio principal de la tienda: los demás redirigen a él o son otra marca."
- "Poné el nombre de la marca (lo que ve el comprador en ese dominio)."
- "Elegí a qué dominio redirige: el principal o el de otra marca."
- "Hay dominios que redirigen a éste: cambialos primero (o dejalo como otra marca)."
- "Ese dominio ya está conectado a otro proyecto de Vercel: hay que sacarlo de allá primero."

### Protección contra bots
En [Tienda web](/config/tienda), abajo de todo, **Protección contra bots**:
- Siempre activo: el **pago (checkout)**, el **ingreso** a la cuenta y la **creación de cuenta** tienen un campo trampa que una persona no ve (si viene lleno, es un programa), un **tiempo mínimo** para completarlos (3 segundos en el pago) y un **tope de intentos por conexión** (en el pago, 15 por hora y 40 por día; al ingresar, 10 por hora y 40 por día; al crear la cuenta, 10 por hora y 30 por día). Quien se pasa ve "Hubo demasiados intentos desde esta conexión. Probá de nuevo en un rato."
- **Frenados en los últimos 7 días**: cuántos intentos se cortaron y por qué.
- **Cloudflare Turnstile** (opcional): se crean las claves en Cloudflare › Turnstile con los dominios de la tienda, se pegan la **clave del sitio** y la **clave secreta** y **"Grabar claves"**. La secreta no se vuelve a mostrar (vacía = queda la que estaba). Con Turnstile, los formularios suman la verificación de Cloudflare, que casi siempre es invisible. **"Apagar Turnstile"** la saca y quedan las otras protecciones. Si Cloudflare no contesta, el formulario sigue andando. Cada verificación sirve para un solo intento: si la compra da un error (un dato que falta, por ejemplo), la pantalla pide sola una nueva antes del siguiente «Confirmar compra»; si se vence, se renueva sola. En el **pago**, si Cloudflare no verifica, la compra **pasa igual** (ya superó el campo trampa, el tiempo mínimo y el tope por conexión) y queda registrada como «sin verificar por Cloudflare»: una compra real no se traba. Al ingresar, crear la cuenta o recuperar la contraseña, sin la verificación no se puede seguir.

### Sacar un dominio

Tacho de la fila → **"Sí"**. Laucen lo saca también de Vercel. Un principal no se puede borrar mientras la tienda tenga otros dominios ("Primero borrá los demás dominios de la tienda…"), ni uno de otra marca mientras haya dominios que redirigen a él ("Primero borrá o cambiá los dominios que redirigen a éste.").

### Pausar la tienda (que no tome pedidos)

En [Canales](/config/canales), lápiz del canal de la tienda → Estado "Pausado" → "Guardar". La tienda se sigue viendo, con el cartel "La tienda no está tomando pedidos en este momento.", y no deja agregar al carrito ni comprar.

### Crear un método de envío

1. En [Métodos de envío](/config/envios), apretá **"Nuevo método de envío"**.
2. Completá **Nombre que ve el comprador**, **Tipo**, **Costo $**, **Gratis desde $** (vacío = nunca), **Plazo**, **Instrucciones** y **"Seguimiento del envío"**: **Automático** (lo informa el transportista: el pedido pasa solo a Despachado y a Entregado, sin botones; por ahora sólo OCA) o **Manual** (se marca con los botones del pedido: una cadetería, un envío propio; el retiro en el local se cierra con "Cliente presente: retira"). Sin elegir, OCA queda automático y el resto manual.
3. **"Crear"**. Nace **apagado**: "Creado (apagado). Prendelo cuando esté listo."
4. Si es "Por provincia", se abre solo para cargar las tarifas: "Creado (apagado). Cargá las tarifas por provincia."
5. Prendé el interruptor **Activo**: "Prendido: ya se ofrece en la tienda."

### Cargar tarifas por provincia

1. Lápiz del método → abrí **"Tarifas por provincia"**.
2. Cargá el importe de cada provincia que quieras; **"Resto del país"** para las demás.
3. **"Guardar"**.

### Prender un medio de pago

1. Si es Mercado Pago o Payway, cargá primero sus credenciales (lápiz de su caja en **Credenciales** → escribí las llaves → **"Grabar"**: "Credenciales guardadas.").
2. Prendé el interruptor **Activo** del medio. Si faltan credenciales: "Para prender Mercado Pago cargá primero el access token (abajo, en Credenciales)." o "Para prender Payway cargá primero la llave pública y la privada (abajo, en Credenciales)."

### Poner un descuento por pagar con transferencia

1. Lápiz de **Transferencia bancaria**.
2. **Descuento %**: ej. 10. En **Cuentas para transferir**, cada cuenta (banco, alias, CBU o CVU, titular y CUIT).
   Para ofrecer transferencia y efectivo juntos (efectivo sólo al retirar en el local): apagá **Efectivo**, llamá a la transferencia «Transferencia o efectivo» y explicalo en su **Aviso en el pago** y en sus **Instrucciones**.
3. **"Guardar"**.

Para un recargo, poné el número en negativo (ej. -10 = 10 % más caro).

## Criterios y reglas

### Tienda web

- **Una tienda = un canal tipo Web minorista** (no archivado). "Crear la tienda web" no crea una segunda si ya hay una. Si ya existe un canal llamado "Tienda web" de otro tipo, avisa que le cambies el tipo en Canales.
- **Toma pedidos sólo si el canal está Activo.** Nace pausada.
- **Precios**: salen de la lista de precios del canal; un producto sin precio en esa lista no se vende en la tienda.
- **Stock**: el disponible del canal (la suma de sus depósitos activos).
- **Slug**: único entre todas las tiendas del sistema (de cualquier organización), porque las direcciones son de todos. Se guarda en minúsculas. Si no tiene slug, se usa el nombre del canal en minúsculas y con guiones.
- **Dominios propios**: los carga cada organización en la sección Dominios; el sistema no trae ninguno fijo. **Uno principal por tienda** (abre la tienda), los de **otra marca** (abren la misma tienda con su nombre, logo, colores, banners y mail) y los demás **redirigen** al principal o a una marca (redirección permanente, conservando la página). En el dominio de una tienda todo abre la tienda (incluso /login), salvo lo que es de la API. Un dominio es de **una sola organización**: no puede estar en dos.
- **El dominio va con la tienda, no con el slug**: cambiar el slug no lo desconecta.
- **Dominios del sistema**: el panel es **laucen.com**; laucen.com.ar y los www redirigen a laucen.com. No se pueden cargar como dominio de una tienda.
- **Estados de un dominio**: "Sin conectar a Vercel" (todavía no se agregó: falta la llave o Vercel no respondió; se reintenta con "Verificar") → "Esperando DNS" (Vercel no ve los registros todavía) → "Verificado (falta el certificado)" → "Con certificado: anda" (abre con https).
- **Los links que salen** (seguimiento del pedido por WhatsApp, vuelta de Mercado Pago, feed para Meta) usan el dominio principal **sólo cuando ya anda** (con certificado); mientras tanto, laucen.com/tienda/slug. Los avisos de Mercado Pago al sistema van siempre a laucen.com.
- **Demora**: un dominio nuevo o borrado puede tardar hasta un minuto en empezar (o dejar) de abrir la tienda.
- **Un dominio que apunta a Laucen y nadie cargó** muestra "Este dominio todavía no está configurado", nunca el panel.
- **Logo**: si la tienda no tiene logo propio, usa el de [Empresa](/config/empresa).
- **Logo sin margen**: el blanco o transparente que tenga la imagen alrededor del dibujo se recorta solo al mostrarlo en la tienda, así el logo llena la franja de arriba aunque la imagen sea grande (ej. 1024×747) con el dibujo en el medio. No hace falta prepararlo en un tamaño especial; conviene que sea ancho y con fondo transparente o del color de la franja.
- **Colores**: sólo se aceptan colores válidos (formato #RRGGBB); vacío = el de siempre.
- **Devoluciones y garantía**: hasta 1000 caracteres cada uno; si están cargados, se muestran en la ficha del producto y en la Ayuda de la tienda.
- **Imágenes**: sólo imágenes subidas; cualquier otra dirección queda vacía.
- **Grabar no toca** la llave API, los interruptores ni otros datos internos del canal: sólo lo de esta ficha. Un campo que dejás vacío se borra.
- **Feed para Meta**: una entrada por variación activa con precio en la lista de la tienda y con foto.
- **Copia del catálogo**: la tienda guarda su catálogo calculado hasta 60 segundos; un cambio de precio puede tardar hasta un minuto en verse en los listados. La ficha del producto, el carrito y el checkout calculan en vivo.

### Métodos de envío

- **Valen para todas las tiendas** de la organización.
- **Nacen apagados**; sólo los activos se ofrecen en el checkout, en el orden de la columna **Orden** (de menor a mayor).
- **Costo según el tipo**:
  - **Retiro en el local**: sin cargo.
  - **Tarifa fija**: el **Costo $**.
  - **Por provincia**: la tarifa de la provincia que eligió el comprador; si esa provincia no tiene tarifa, la de "Resto del país"; si tampoco hay, el **Costo $**.
  - **A convenir**: $ 0 en el pedido; se muestra "A convenir".
- **Gratis desde $**: si el total de los productos (después de descuentos de reglas y del medio de pago) llega a ese importe, el envío es gratis. Vacío = nunca. Una regla comercial de "envío bonificado" también lo deja gratis.
- **Retiro y A convenir no piden dirección** en el checkout; los demás exigen calle, localidad y provincia.
- **OCA a domicilio / a sucursal**: lo que cotiza OCA con el código postal del comprador y el peso y las medidas del carrito, más el **Costo $** si tiene. Ver [OCA](/config/envios/oca).
- **Andreani a domicilio / a sucursal**: lo mismo, con lo que cotiza Andreani. Ver [Andreani](/config/envios/andreani).
- **Andreani**: "próximamente": no se puede elegir ni prender.
- Los importes son en pesos y no pueden ser negativos.
- La tienda anuncia "Envío gratis desde $ …" (y la pastilla "Llega gratis" en cada producto que llega) con el menor "Gratis desde" de los métodos de tarifa fija, por provincia u OCA (a domicilio o a sucursal) activos (o "Envío gratis" si una tarifa fija cuesta 0). Sólo si la tienda vende en pesos.

### Medios de pago

- **Valen para todas las tiendas.** Los cinco existen siempre: si falta alguno, se crea apagado al abrir la pantalla.
- **Descuento**: entre -100 % y 100 %; negativo = recargo. Se aplica sobre el total de los productos después de las reglas comerciales (no sobre el envío) y se muestra como "Descuento por pagar con …" o "Recargo por pagar con …".
- **Para prender Mercado Pago** hace falta el access token; **para prender Payway**, la llave pública y la privada.
- **Credenciales**: nunca se muestran, ni en parte; sólo "cargada" o "sin cargar". Un campo vacío al grabar deja la que estaba. Se les sacan los espacios.
- **Qué pasa con el pedido según el medio**:
  - **Mercado Pago**: el comprador va a pagar a Mercado Pago (tarjeta, dinero en cuenta o efectivo). Cuando Mercado Pago avisa que el pago se aprobó, el pedido pasa solo a pagado. Una vez facturado, lo cobrado se asienta en la cuenta **"Mercado Pago — Tienda web"** y entra como movimiento "Cobro del pedido …" en esa cuenta de [Caja y bancos](/administracion/tesoreria) (los demás medios no pasan por esa cuenta). Las cuotas máximas que ofrece salen de los planes de cuotas que comparten todos los productos del carrito.
  - **Payway**: paga con tarjeta en la página del pedido; si se aprueba, el pedido queda pagado. **La marca de la tarjeta no se elige**: al escribir el número se reconoce sola (Visa, Mastercard, Cabal, American Express o Naranja, y si es de crédito o de débito) y aparece en "Tarjeta". Si la tarjeta no sirve para la forma de pago elegida (por ejemplo, una de crédito cuando se eligió **Tarjeta de débito**, con descuento), lo dice ahí mismo y no deja pagar hasta usar otra tarjeta o cambiar la forma de pago. Si no se puede saber si es de crédito o de débito, se elige entre las dos. Si igual Payway la rechaza porque la tarjeta no corresponde a la marca, el cartel lo dice así ("la tarjeta no corresponde a la marca o al tipo elegido").
  - **Transferencia**: el pedido queda pendiente de pago hasta que se confirma: a mano en el pedido, o solo cuando el comprador manda el comprobante (por WhatsApp o lo sube el equipo) y la transferencia aparece en la cuenta de Mercado Pago del canal.
  - **Envío por OCA**: cuando el pedido queda pagado (con cualquier medio), el envío se da de alta solo en OCA (ver [OCA](/config/envios/oca)).
  - **Envío por Andreani**: igual, se da de alta solo en Andreani; después se paga en el portal de Andreani PyMEs (ver [Andreani](/config/envios/andreani)).
  - **Efectivo**: el pedido queda «A cobrar»: reserva el stock ya y entra en picking sin esperar el pago; el cobro se confirma al entregarlo.
  - **Cuenta corriente / a convenir**: sólo lo ven y usan los clientes con cuenta en la tienda marcados con cuenta corriente en su ficha. El pedido queda "a convenir" y también reserva el stock y entra en picking enseguida.

## Preguntas frecuentes

**¿Dónde activo o pauso la tienda?**
En [Canales](/config/canales), cambiando el Estado del canal de la tienda.

**¿Dónde cambio con qué precios vende la tienda?**
En [Canales](/config/canales): la lista de precios del canal de la tienda.

**Creé un método de envío y no aparece en la tienda. ¿Por qué?**
Porque nace apagado: prendé su interruptor Activo.

**No me deja prender Mercado Pago.**
Falta cargar el access token en Credenciales.

**¿Cómo hago un recargo por pagar con tarjeta?**
Poné un descuento negativo en ese medio (ej. -10 = 10 % más caro).

**¿Puedo ver la llave de Mercado Pago que está cargada?**
No, nunca se muestra. Si dudás, cargala de nuevo.

**Cargué el dominio y sigue en "Esperando DNS".**
Revisá que los registros estén cargados tal cual en el DNS del dominio (y, en Cloudflare, sin proxy). Puede tardar unas horas: apretá "Verificar" más tarde.

**No me aparece "Nuevo dominio".**
Falta el permiso «Configurar dominios de la tienda» en tu rol.

**¿Por qué la tienda muestra otro logo que el de la empresa?**
Porque la tienda tiene logo propio; si lo borrás, usa el de [Empresa](/config/empresa).

**¿OCA y Andreani funcionan?**
Sí: OCA se conecta en [OCA](/config/envios/oca) y Andreani en [Andreani](/config/envios/andreani).

**Cambié un precio y la tienda sigue mostrando el viejo en el listado.**
El listado se actualiza cada minuto; en la ficha del producto ya se ve el nuevo.

## Relacionado

- [Canales](/config/canales)
- [Empresa](/config/empresa)
- [Reglas comerciales](/config/reglas)
- [Cuotas](/config/cuotas)
- [Listas de precios](/catalogo/precios)
- [Pedidos](/ventas/pedidos)
- [Clientes](/ventas/clientes)
