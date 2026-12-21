---
titulo: Seguimientos
menu: Catálogo › Seguimientos
ruta: /catalogo/seguimientos
rutas: /catalogo/seguimientos, /catalogo/seguimientos/importar, /catalogo/seguimientos/propuestas, /catalogo/seguimientos/revisar
permiso: productos_ver
resumen: El estado del precio de mercado de cada producto (confirmado, monitoreado sin confirmar o sin seguimiento) y los que tienen publicaciones seguidas solas por revisar.
---

## Para qué sirve

Muestra, producto por producto, **qué tan controlado está su precio contra la competencia**, según las publicaciones de otros vendedores que sigue (pestaña **Seguimiento** de la ficha). Sobre todo sirve para **revisar lo que siguió sola la búsqueda de precio de mercado**: hasta que una persona lo confirma, ese seguimiento no cuenta para la regla de precio.

## Cómo se llega

Menú **Catálogo › Seguimientos**.

## Qué hay en la pantalla

- Buscador **"Buscar SKU o título"** con "Comienza por".
- **Excluir notebooks**: tildada de entrada; destildada, aparecen también las notebooks.
- **Ver**: de entrada **Todos los que siguen algo**; también **★ La elegida no es la que manda (N)** (ver abajo), **Con 🤖 automáticas sin revisar (N)**, **Precio de mercado confirmado (N)** y **Sin seguimiento** (los productos activos que no siguen nada).
- **Productos**: de entrada **A la venta (N)** (con publicación activa en Mercado Libre y stock disponible); o **Todos**.
- **Revisión**: de entrada **Por revisar (N)**; también **Revisados (N)** o **Todos**.
- Arriba de la tabla, **Avance de la revisión**: cuántos de los productos a la venta ya se marcaron **✓ Producto revisado**, y qué porcentaje.
- Una fila por producto: foto y **SKU** (lleva a la pestaña Seguimiento de su ficha) con el título; **Revisado** (✓ y la fecha si una persona lo marcó revisado; «⚠ hay nuevas» si después entraron publicaciones nuevas; «—» si no); **Clásica** de hoy con la marca del precio de mercado (✓ verde confirmado, ? ámbar monitoreado sin confirmar, ○ gris sin seguimiento); **Dispo.** (stock disponible en los depósitos activos); **Stock $** (la plata en stock: disponible × Clásica); **Sigue** (cuántas publicaciones sigue, sin las excluidas de la regla); **Sin revisar** (las seguidas solas que nadie confirmó); **Más barata seguida** (precio y vendedor; «sin revisar» si es una de ésas; debajo, en naranja, **⚠ La elegida por … no manda** cuando una persona eligió una publicación como la comparable y otra que cuenta para la regla está más barata); **Mercado** (el precio de la última búsqueda de precio de mercado y cuántas publicaciones iguales encontró) y **Dif.** (el mercado contra la Clásica, en verde si está más arriba).
- Se ordena tocando el título de cada columna; sin tocar ninguno, **de la que tiene más plata en stock a la que menos** (Stock $). De a 50 filas.
- La Clásica y el stock de los productos que siguen algo se calculan cada 15 minutos (así la pantalla abre rápido): un cambio de precio o de stock puede tardar eso en verse acá.

Arriba a la derecha, **Propuestas pendientes (N)** lleva a la lista de lo que la regla de precio dejó esperando «Aplicar» (ver abajo), **⚙ Configuración** lleva a [Seguimiento de publicaciones](/config/seguimiento) (cada cuánto se leen, tope de gasto, pausadas) y **Importar de Virtual Seller** lleva a la pantalla para subir el informe de seguimientos de Virtual Seller (ver abajo).

## Cómo se hace

### Revisar lo que se siguió solo

1. Elegí **Ver: Con 🤖 automáticas sin revisar**.
2. Tocá el SKU: abre la pestaña **Seguimiento** del producto.
3. Mirá cada publicación marcada **🤖 Automática · sin revisar** (al pasar el mouse sobre la marca, el motivo de la IA; la ↗ abre la publicación en Mercado Libre).
4. Si es el mismo producto, tildá **Revisada** en su fila; si no, el tacho la deja de seguir. **✓ Confirmar todas (N)**, arriba a la derecha de la caja, confirma todas juntas.

### Marcar un producto como revisado

En la pestaña **Seguimiento** del producto, arriba de todo, un recuadro dice **Por revisar** con el botón **✓ Producto revisado**. Cuando una persona miró las publicaciones que se siguen (tildó **Revisada** las 🤖 que sirven, excluyó o borró las que no), aprieta ese botón: queda **✓ Revisado por … el …** (con **Desmarcar** para volverlo atrás). Si después entra una publicación seguida nueva, el recuadro avisa cuántas y el producto vuelve a contar como **por revisar** hasta que se aprieta **✓ Revisado de nuevo**.

### Propuestas pendientes

**Propuestas pendientes (N)**, arriba a la derecha ([abrir](/catalogo/seguimientos/propuestas)), junta todo lo que la regla de precio (en «Proponer el cambio y esperar mi clic») dejó esperando: por producto y variación, la **Clásica** de hoy, la **propuesta**, el **cambio** en pesos y %, el **piso** de la regla (si es por margen sobre el costo, el de hoy, con el margen debajo), **contra quién** compara y desde cuándo espera; primero los cambios más grandes. En cada producto, **Aplicar** cambia la lista Clásicas (desde ahí, el esquema de precios lo lleva a las cuentas y planes) y **Descartar** la deja como está. Arriba a la derecha, **Aplicar todas** y **Descartar todas** (preguntan antes y corren de fondo). Las pestañas separan de dónde sale cada propuesta: **De la regla** (la regla de precio) y **De una planilla** (precios revisados a mano en una planilla y cargados para aplicar con un clic; «Contra quién» dice qué planilla). Con una pestaña elegida, los botones pasan a **Aplicar estas** y **Descartar estas** y actúan sólo sobre lo que muestra. Si el producto tiene la regla de precio prendida, la regla reemplaza la propuesta de una planilla la próxima vez que se revisa.

### Para revisar

**Para revisar (N)**, arriba a la derecha ([abrir](/catalogo/seguimientos/revisar)), junta los productos con regla de precio en los que conviene que una persona mire algo. La regla los marca cada vez que se revisa:

- **En el piso**: la competencia está más barata que tu piso (el margen mínimo sobre el costo), así que la regla no le puede ganar. Hay que ver si conviene bajar el margen, excluir a ese competidor o dejarlo así.
- **Sin competencia (al techo)**: ninguna de las publicaciones seguidas está activa: si la Clásica está más abajo que el techo, sube al techo; si está más arriba, no se toca (el techo nunca baja el precio). Conviene buscar competencia nueva.
- **Referencia rara**: la publicación que manda cuesta menos del 40 % de tu Clásica (suele ser otro producto, un pack o un precio de mentira) o más del triple del techo.
- **Cambió quién manda**: la publicación de referencia es otra que en la revisión anterior (por ejemplo, porque la que mandaba se pausó).

La pestaña **Debajo del piso** ([abrir](/catalogo/seguimientos/revisar?ver=bajo_piso)) junta los productos que alguien mandó a vender debajo del piso con **Vender debajo del piso** (en la pestaña Seguimiento del producto): la Clásica de hoy (en rojo), el piso, quién lo hizo y desde cuándo, cada precio con su ganancia sobre el costo y sobre la venta. La regla no los toca. **Volver a la regla** la vuelve a prender para ese producto: si sigue debajo del piso, sube al piso.

Arriba, pestañas por tipo de aviso con cuántos hay. Por producto: **Qué pasa** (los avisos y la última revisión de la regla), la **Clásica** de hoy, el **piso** y el **techo** de hoy, la **referencia** (con la ↗ a Mercado Libre), el **objetivo** (adonde la lleva la regla; sin competencia, el techo; en rojo «debajo del piso» si queda debajo) y desde cuándo; debajo de cada precio, su ganancia sobre el costo y sobre la venta (después de lo que cobra Mercado Libre, con el costo al dólar de hoy). Si el objetivo queda debajo del piso, la Clásica queda en el piso: la regla nunca la deja debajo. **✓ Revisado** lo saca de la lista sin cambiar el precio, hasta que el aviso cambie. Para poner otro precio, se cambia a mano en la ficha. El SKU abre la pestaña Seguimiento del producto.

### Importar los seguimientos de Virtual Seller

Virtual Seller exporta un informe con todos los seguimientos de precios que tenía programados («Seguimientos totales»). Para pasarlos a Laucen:

1. En **Catálogo › Seguimientos**, botón **Importar de Virtual Seller**, arriba a la derecha ([abrir](/catalogo/seguimientos/importar)).
2. Elegí el archivo tal como lo bajaste de Virtual Seller (.xls) y apretá **Importar**.
3. Se importa de fondo: el botón dice «Trabajando…», podés ir a otra pantalla y al terminar aparece un cartel abajo a la derecha con lo que entró. Cada importación tiene a la derecha **Volver a importar**, que lee otra vez el mismo archivo (pregunta antes): no duplica nada y suma lo que antes no había entrado. La tabla **Importaciones (N)** de esa pantalla guarda cada importación: filas, nuevas, puestas al día o que ya estaban, productos, activas y pausadas, las que eran nuestras, y los **SKU que no están** en el catálogo (tocándolo, la lista con el ID del seguimiento y cuántas filas).

Cómo se lee el informe:
- **El producto sale del ID del seguimiento**: el SKU nuestro antes del año y el número («SKU00680-U-2026-1» es el SKU00680-U; los viejos traen «SEG-» adelante, que se saca). Si el ID trae un «SKU» y cinco cifras en cualquier lado, ése vale aunque esté escrito de otra forma («A8SEG-SKU03373-2025-1», «SKU00452-19», «SKU03514.2024-1», «SKU003305-2019-2» → SKU03305). Si el ID es el número de una publicación nuestra con la fecha («MLA754852459 21/04/2023 12:43»), el producto es el de esa publicación. Un ID con varios SKU juntos o sólo con texto («SEG PIONEER») no se puede asignar. La columna SKU del informe no se usa: es el código del vendedor de enfrente.
- **No entran**: las publicaciones de nuestras cuentas; las **terminadas**; las de **notebooks** (por la familia Notebooks del producto o porque el título de la publicación empieza con «Notebook»); las de un SKU que ya no está en el catálogo; y las de un producto **sin ninguna publicación activa ni pausada en Mercado Libre** (sólo cerradas, o ninguna). Las de un producto con la publicación pausada (por ejemplo, por falta de stock) **sí entran**, para tenerlas cargadas cuando se vuelva a comprar. La tabla **Importaciones** cuenta las notebooks y lista, tocándolos, los SKU sin publicación activa ni pausada y los que no están en el catálogo.
- Cada publicación entra **revisada** (la eligió una persona en Virtual Seller), con su vendedor, título, último precio (y el tachado), tipo de publicación, cuotas y estado; ese precio queda como la primera lectura del historial.
- **Las pausadas entran igual**: se ven aparte, en **Pausadas** de la pestaña Seguimiento, y la regla de precio no las usa.
- Los vendedores chinos de Mercado Libre (apodo «CN…ARR») quedan marcados **🌐 Internacional**: no cuentan para la regla.
- Si una ya se seguía, queda como estaba (no cambia de dónde salió); el precio y el estado se ponen al día si lo que había era más viejo. Importar el mismo archivo dos veces no duplica nada.
- Las lecturas solas corren por tandas a lo largo del día. En un producto con la regla de precio prendida, las que importan para la regla (la elegida, las 3 más baratas de las que cuentan y las de catálogo) se leen cada 3 días si el producto tiene mucho stock (desde el monto de «Mucho stock desde», al costo) y cada 7 días si no. Para la regla cuenta lo leído en los últimos 8 días.
- Después se releen solas cada tantos días ([Seguimiento de publicaciones](/config/seguimiento)) **sólo las de productos a la venta** (con publicación activa en Mercado Libre y stock disponible), dentro del tope de gasto del mes; la columna **Productos** dice cuántos están a la venta. Las de los demás quedan de referencia en la pestaña Seguimiento del producto, con el último precio del informe, y se leen sólo a pedido (**Leer ahora**). Las de catálogo se leen por la página del catálogo, una vez por catálogo. De un catálogo, Mercado Libre muestra sólo el precio de la publicación que gana: las que seguís y no ganan quedan «sin dato», no cuentan para la regla y se vuelven a mirar recién en su próximo turno. Por eso, si la que gana no es ninguna de las que seguís, se agrega sola como seguida (🤖 automática, «Gana el catálogo …»); nace **revisada** si ese producto ya tenía una revisada en el mismo catálogo, y sin revisar si no. No se agrega si es una publicación nuestra o si alguien la descartó en ese producto.

## Criterios y reglas

- **La que manda y la elegida**: la regla de precio compara siempre contra **la más barata** de las seguidas que cuentan (activas, revisadas, en pesos, sin las excluidas ni las internacionales), y eso se recalcula en cada lectura: si mañana otra queda más barata, pasa a mandar ésa. Una persona puede marcar una publicación como **★ elegida** (la que, a su criterio, es la comparable): no fija la regla, pero si otra está más barata se avisa para revisarla. Si esa otra no sirve para comparar, se tilda **Fuera de la regla** en la pestaña Seguimiento del producto.
- **Precio de mercado confirmado**: sigue al menos una publicación que una persona agregó (con **+ Seguir** o por número) o revisó.
- **Monitoreado sin confirmar**: sólo sigue publicaciones que eligió sola la búsqueda de precio de mercado y nadie revisó.
- **Sin seguimiento**: no sigue ninguna (no cuentan las excluidas de la regla).
- Las seguidas solas se leen igual que las demás, pero **la regla de precio no las usa** hasta que se confirman.
- **Mercado** = el cuarto más barato de las publicaciones que la IA juzgó iguales en la última búsqueda de precio de mercado ([Sugerencia de compra](/compras/sugerencia)).
- Aparecen también los productos inactivos que siguen algo.

## Relacionado

- [Revisar los seguimientos antes de prender las reglas](/manuales/guia-seguimientos) (guía paso a paso)

- [Productos](/catalogo/productos) (pestaña Seguimiento, la marca del precio de mercado)
- [Sugerencia de compra](/compras/sugerencia) (búsqueda de precio de mercado)
- [Seguimiento de publicaciones](/config/seguimiento) (cuántas seguir solas por producto)
- [Listas de precios](/catalogo/precios) (filtro por precio de mercado)
