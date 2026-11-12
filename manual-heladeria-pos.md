# 🍦 Manual del cajero — Heladería Tropical POS 2.0

Este manual explica el turno completo: abrir caja, vender, enviar comandas, imprimir, cerrar caja, revisar reportes y respaldar la información.

La aplicación funciona **sin internet**. Todo se guarda en el computador donde está instalada.

---

## 1. Antes de empezar

Al abrir la app verás el menú lateral y la vista **Vender**.

- Si es un día nuevo, la caja aparece **cerrada**. Debes abrirla antes de cobrar.
- Los precios están en pesos colombianos (COP) y se muestran con separador de miles.
- El indicador superior muestra la hora y si la caja está abierta.

### Atajos de teclado

| Tecla | Acción |
|---|---|
| `F2` | Buscar producto |
| `F4` | Vaciar el ticket |
| `F8` | Enviar comanda a cocina |
| `F9` | Ir al efectivo recibido |
| `F12` | Cobrar |
| `Esc` | Cerrar ventana, limpiar búsqueda o cerrar menú |
| `?` | Ver la ayuda |

---

## 2. Abrir la caja

1. Haz clic en **Caja cerrada** (arriba a la derecha) o entra a **Caja**.
2. Pulsa **Abrir caja**.
3. Escribe la **base inicial** en efectivo (por ejemplo, 50.000 para el cambio).
4. Confirma.

Desde ese momento la app permite cobrar. La vista **Caja** muestra:

- Efectivo esperado (base + ventas en efectivo + ingresos − retiros).
- Ventas del turno por método de pago.
- Movimientos de ingreso y retiro.
- Botón **Cerrar caja**.

> Si necesitas sacar o meter dinero durante el turno, usa **Ingreso** o **Retiro** y escribe el motivo. Así el arqueo final cuadra.

---

## 3. Vender

1. Entra a **Vender**.
2. Busca el producto por nombre, categoría o código, o usa los filtros de categoría.
3. Haz clic en la tarjeta para agregarlo al ticket. Cada clic aumenta la cantidad.
4. Ajusta cantidades con **−** y **+**, o elimina una línea con el ícono de papelera.
5. Elige el método de pago: **Efectivo**, **Tarjeta** o **Transferencia**.
6. Si es efectivo, escribe lo que entrega el cliente. La app calcula el cambio.
7. Pulsa **Cobrar** o `F12`.

Al confirmar:

- Se descuenta el stock automáticamente.
- Se guarda la venta con su número, detalle y ganancia.
- Se muestra el cambio y el resumen de la venta.

### Descuentos

Pulsa **Agregar descuento** en la zona de pago, escribe el valor y confirma. El descuento se aplica antes del IVA y queda registrado en la venta.

### Si te equivocas

- **Vaciar ticket** (`F4`) borra el ticket actual, no la venta ya cobrada.
- Para anular una venta cobrada, entra a **Ventas**, abre el ticket y usa **Anular venta**. La anulación devuelve el stock y queda marcada en el historial.

---

## 4. Comandas (cocina / barra)

La comanda es la orden de preparación. **No incluye precios.**

### Enviar una comanda

1. Agrega los productos al ticket.
2. Pulsa **Comanda** en el ticket, o `F8`.
3. Revisa la vista previa y pulsa **Imprimir comanda** si quieres sacarla en papel.

Solo se envían los ítems que **aún no tienen comanda**. Si agregas más unidades del mismo producto, la siguiente comanda incluye únicamente las nuevas.

### Tablero de comandas

En **Comandas** puedes filtrar por:

- **Activas**: pendientes y listas.
- **Pendientes**: en espera de cocina.
- **Listas**: para entregar en mesa.
- **Entregadas**: historial del turno.
- **Todas**.

Cada tarjeta permite:

- **Lista**: cocina terminó la preparación.
- **Entregar**: el mesero confirmó la entrega.
- **Imprimir**: vuelve a sacar la comanda.

El contador del menú muestra cuántas comandas están activas.

---

## 5. Inventario

Entra a **Inventario** para ver todos los productos.

### Crear un producto

1. Pulsa **Agregar producto**.
2. Completa código, nombre, categoría, precio de venta, costo, stock inicial y stock mínimo.
3. Guarda.

El código se guarda en mayúsculas. No se permiten códigos repetidos.

### Editar o ajustar

- Usa el ícono de lápiz para editar los datos.
- Usa el ícono de caja para **ajustar stock** (entrada, salida o conteo).
- El ícono de ojo activa o desactiva un producto sin borrar su historial.

### Alertas

Un producto aparece como **stock bajo** cuando su cantidad es menor o igual al stock mínimo (del producto o el global de Ajustes). Si llega a cero, aparece como **agotado**.

### Eliminar

Solo se puede eliminar un producto sin ventas registradas. Si ya tiene ventas, desactívalo para conservar el historial.

### Categorías

Puedes crear categorías nuevas desde el formulario de producto. No se permiten nombres repetidos aunque cambien mayúsculas y minúsculas.

---

## 6. Ventas y reportes

### Ventas

En **Ventas** ves el historial con filtros por fecha, método de pago, estado y búsqueda.

- Pulsa el ícono de ojo para abrir el ticket.
- Desde el ticket puedes imprimirlo o anularlo.
- **Exportar CSV** genera un archivo con las ventas filtradas (se abre en Excel).

### Reportes

En **Reportes** selecciona el periodo (hoy, 7 días, 30 días o rango personalizado). Verás:

- Ventas totales, tickets, ticket promedio y utilidad.
- Gráfico de ventas por día.
- Productos más vendidos.
- Ventas por categoría.
- Margen del periodo.

La utilidad se calcula con el costo registrado de cada producto.

---

## 7. Imprimir tickets y comandas

Entra a **Impresión**.

1. Elige la impresora. La opción **Impresión del sistema** abre el diálogo de Electron, donde seleccionas la térmica instalada en Windows.
2. Elige el ancho: **58 mm** o **80 mm**.
3. Define copias (1 a 3).
4. Escribe el encabezado y el pie del ticket.
5. Activa, si quieres:
   - **Imprimir ticket automáticamente al cobrar**.
   - **Imprimir comanda al agregar productos**.
6. Pulsa **Guardar impresión**.
7. Usa **Imprimir prueba** para verificar el papel.

La vista previa muestra el ticket o la comanda tal como se imprimirá. Esta versión usa el diálogo del sistema; no envía ESC/POS directamente a la impresora.

> Si la impresora no aparece, instálala primero en Windows y vuelve a abrir el diálogo de impresión.

---

## 8. Cerrar la caja

1. Entra a **Caja**.
2. Revisa el efectivo esperado y los movimientos.
3. Pulsa **Cerrar caja**.
4. Escribe el **efectivo contado** y una nota si hace falta.
5. Confirma.

La app calcula la diferencia entre lo esperado y lo contado y guarda el cierre del turno. Después del cierre no se puede cobrar hasta abrir una caja nueva.

---

## 9. Ajustes, respaldos y datos

En **Ajustes** puedes cambiar:

- Nombre, dirección, teléfono, NIT y correo de la heladería.
- IVA (%) y si el precio ya lo incluye.
- Stock mínimo global.
- Pie del ticket.

### Exportar respaldo

1. Pulsa **Exportar respaldo**.
2. Elige la carpeta y el nombre del archivo JSON.
3. Guarda una copia fuera del equipo (USB, nube o correo).

El respaldo incluye productos, ventas, detalles, caja, comandas y configuración.

### Importar respaldo

1. Pulsa **Importar respaldo**.
2. Selecciona el archivo JSON.
3. Confirma.

> La importación **reemplaza** todos los datos actuales. Haz un respaldo antes de importar.

### Dónde se guardan los datos

- En modo portátil: carpeta `HeladeriaPOS-datos` junto al ejecutable.
- En desarrollo: carpeta de datos de Electron (`HeladeriaTropicalPOS`).

No borres esa carpeta si quieres conservar las ventas.

### Reiniciar todo

**Ajustes → Zona peligrosa → Reiniciar datos** borra todo y deja la app como nueva. Úsalo solo si tienes un respaldo.

---

## 10. Problemas frecuentes

**No puedo cobrar**
Abre la caja primero. El botón de cobro se habilita cuando hay una sesión abierta y productos en el ticket.

**El cambio aparece en gris**
Escribe el efectivo recibido o pulsa uno de los montos sugeridos. Si el monto es menor al total, la app avisa que falta dinero.

**Un producto no aparece en Vender**
Puede estar desactivado o sin stock. Revísalo en Inventario.

**La comanda no incluye un producto**
Ese producto ya tenía una comanda enviada. Agrega más unidades y vuelve a enviar; solo saldrán las nuevas.

**No se imprime**
Verifica que la impresora esté instalada en Windows, elige **Impresión del sistema** y usa **Imprimir prueba**. El diálogo de Electron es el que selecciona la impresora final.

**Los datos no aparecen**
Confirma que estás abriendo la misma instalación y que la carpeta de datos no se movió ni se borró. Restaura el último respaldo si es necesario.

---

## 11. Recomendaciones de operación

- Abre y cierra la caja en cada turno.
- Registra ingresos y retiros en el momento, con motivo.
- Revisa **Resumen** y **Reportes** al final del día.
- Exporta un respaldo al menos una vez por semana.
- Mantén actualizados precios, costos y stock mínimo.
- Usa códigos cortos y consistentes para el lector de barras.

---

**Heladería Tropical POS 2.0**  
Cúcuta, Norte de Santander
