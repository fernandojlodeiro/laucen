---
titulo: Impuesto al cheque
menu: Administración › Impuesto al cheque
ruta: /administracion/mercadopago/cheque
rutas: /administracion/mercadopago/cheque
permiso: mercadopago_ver
resumen: Un Excel en el Drive, que se actualiza solo, con el impuesto a los débitos y créditos que retuvo Mercado Pago por empresa, mes y cuenta.
---

## Para qué sirve

Deja en el Drive un único archivo, **Reporte de impuesto al cheque.xlsx**, con lo que Mercado Pago retuvo por el impuesto a los débitos y créditos, para pasarle al contador.

## Cómo se llega

Menú **Administración › [Impuesto al cheque](/administracion/mercadopago/cheque)**.

## Qué hay en la pantalla

- Arriba, el enlace al archivo, cuándo se subió y revisó por última vez y, en rojo, lo que esté fallando.
- La lista de cuentas de Mercado Pago, con su empresa, su CVU y si está conectada.
- **"Actualizar ahora"**, arriba a la derecha: rehace el archivo y lo sube al Drive, haya cambios o no.

## Cómo se hace

### Cargar o corregir el CVU de una cuenta
1. Tocá el lápiz de la fila.
2. Escribí el CVU (22 números) y **"Grabar"**.
3. Tocá **"Actualizar ahora"** para que salga en el archivo.

### Sumar una cuenta
1. Entrá a Mercado Pago, en el mismo navegador, con la cuenta que querés sumar.
2. En esta pantalla, **"Conectar otra cuenta de Mercado Pago"** y aprobá. Conectarla sólo permite leer: no mueve plata.
3. En las horas siguientes se piden sus meses y aparecen en el archivo.

## Criterios y reglas

- Una pestaña por empresa, una fila por mes, y por cada cuenta **Cobros**, **Pagos y transferencias** y **Total**. Arriba de cada cuenta, su CVU.
- **Cobros**: el impuesto retenido sobre lo cobrado, neto (las devoluciones restan). **Pagos y transferencias**: el retenido sobre lo que sale. No incluye Ingresos Brutos ni otras retenciones.
- El mes es el del movimiento de la plata, en hora argentina.
- Al cierre de cada ejercicio hay una fila de total; el ejercicio en curso muestra el acumulado.
- **"sin dato"**: no hay información de esa cuenta en ese mes (cuenta sin conectar o reporte que no llegó). No es cero.
- **"(incompleto)"**: el número suma sólo lo que hay; falta alguna cuenta o mes. La última columna dice cuál.
- Cada empresa tiene un mes de arranque: su pestaña empieza ahí y no se piden meses anteriores.
- Si borrás el archivo del Drive, se vuelve a crear en la próxima revisión o al tocar "Actualizar ahora". Si lo tenés abierto en tu computadora, cerralo y volvé a abrirlo para ver lo último.
- Sólo entran meses terminados. Desde el día 2 se le pide a Mercado Pago el mes anterior de cada cuenta, y el archivo se actualiza solo.
- Si una cuenta se desconecta, el mes no llega o no se puede subir el archivo, les llega un mail a los superadministradores.

## Relacionado

[Mercado Pago](/administracion/mercadopago) · [Google Drive](/config/google-drive)
