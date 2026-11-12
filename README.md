<div align="center">

  <img src="https://img.shields.io/badge/versi%C3%B3n-2.0.0-b8425a" alt="Versión 2.0.0">
  <img src="https://img.shields.io/badge/Electron-29-47848F?logo=electron&logoColor=white" alt="Electron 29">
  <img src="https://img.shields.io/badge/IndexedDB-Dexie%203-4A90D9" alt="Dexie 3">
  <img src="https://img.shields.io/badge/Chart.js-4-FF6384?logo=chartdotjs&logoColor=white" alt="Chart.js 4">
  <img src="https://img.shields.io/badge/Offline-100%25-4e8c7c" alt="100% offline">

  <h1>🍦 Heladería Tropical POS</h1>

  <p>
    <strong>Punto de venta de escritorio para heladerías</strong><br>
    Ventas, comandas, caja, inventario y reportes. Todo local, sin internet y en pesos colombianos.
  </p>

</div>

---

## ✨ Qué incluye

| Módulo | Para qué sirve |
|---|---|
| **Vender** | Catálogo por categorías, búsqueda por nombre/código, ticket con cantidades y cobro en efectivo, tarjeta o transferencia |
| **Comandas** | Envío a cocina/barra de los ítems nuevos, tablero con estados pendiente → lista → entregada e historial |
| **Resumen** | Ventas del día, tickets, ticket promedio, efectivo esperado, últimas ventas y alertas de stock |
| **Caja** | Apertura con base, ingresos, retiros, arqueo y cierre del turno con diferencia |
| **Inventario** | Productos, costos, precios, stock mínimo, ajustes de stock y activación/desactivación |
| **Ventas** | Historial filtrable, detalle de cada ticket, anulación y exportación CSV |
| **Reportes** | Ventas por día, ranking de productos, categorías, margen y utilidad del periodo |
| **Impresión** | Tickets de 58/80 mm, comandas, copias, encabezado/pie y vista previa |
| **Ajustes** | Datos de la empresa, IVA, stock mínimo, respaldo/importación y reinicio |

### Puntos clave

- **100 % offline**: IndexedDB con Dexie; fuentes, Chart.js y Dexie viajan dentro de la app.
- **Ventas atómicas**: descuento de stock, detalle, movimiento de inventario y sesión de caja en una sola transacción.
- **Caja real**: no se puede cobrar sin una sesión de caja abierta; el cierre calcula el efectivo esperado.
- **Comandas sin precios**: se envía solo lo pendiente, con número, hora, ítems y cantidades.
- **Respaldos versionados**: JSON completo + exportación CSV de ventas, con diálogo nativo para elegir dónde guardar.
- **Diseño pastel 2026**: Fraunces + Instrument Sans + JetBrains Mono, animaciones suaves y modo responsive con cajón lateral.

---

## ⌨️ Atajos

| Tecla | Acción |
|---|---|
| `F2` | Enfocar la búsqueda de productos |
| `F4` | Vaciar el ticket actual |
| `F8` | Enviar comanda a cocina |
| `F9` | Enfocar el efectivo recibido |
| `F12` | Cobrar la venta |
| `Esc` | Cerrar modal, limpiar la búsqueda o cerrar el cajón lateral |
| `?` | Abrir la ayuda de atajos |

---

## 🖨️ Impresión de tickets y comandas

La versión 2.0 usa la **impresión del sistema**: al imprimir, Electron abre su diálogo y allí se elige la impresora térmica, el papel y las copias. El ancho se configura en `58 mm` u `80 mm` y la app genera una hoja dedicada (`#print-area`) con el formato correcto.

En **Impresión** puedes:

- Elegir impresora y tipo (tickets, comandas o ambas).
- Configurar ancho de papel, copias, encabezado y pie.
- Activar la impresión automática del ticket al cobrar o de la comanda al agregar productos.
- Ver una vista previa real y usar **Imprimir prueba**.

### Esquema para conectar una impresora térmica

La capa `app/js/printer.js` expone `window.Printer` con:

- `listPrinters()`
- `printTicket(invoice, details?)`
- `printCommand(order)`
- `printTest(kind, overrides?)`
- `ticketHTML(...)`, `commandHTML(...)`, `status()` y `settings()`

Hoy todo se resuelve con `window.print()`. Si más adelante se agrega un backend local ESC/POS, basta con exponer desde `preload.js`:

```js
window.desktop.print = {
  listPrinters(),
  ticket({ invoice, details, paper, copies }),
  command({ order, paper, copies }),
  test({ kind, paper, copies })
};
```

`Printer` detecta ese puente automáticamente y lo usa sin cambiar la interfaz. Esta versión **no** envía comandos ESC/POS directamente ni abre puertos.

---

## 💾 Datos, respaldo y modo portátil

- La base se llama `HeladeriaTropicalDB` y vive en IndexedDB.
- En modo portátil, los datos se guardan en `HeladeriaPOS-datos/` junto al ejecutable.
- En desarrollo se usa la carpeta de datos de Electron (`appData/HeladeriaTropicalPOS`).
- **Respaldo**: Ajustes → *Exportar respaldo* genera un JSON completo (productos, ventas, detalles, caja, comandas, configuración).
- **Importar**: reemplaza la base con el contenido de un respaldo válido.
- **CSV**: Ventas → *Exportar CSV* (desde/hasta, método de pago, estado y búsqueda).

> Guarda el respaldo fuera del equipo. La importación es destructiva: reemplaza los datos actuales.

---

## 🛠️ Tecnologías

| Capa | Herramienta |
|---|---|
| Escritorio | Electron 29 con `contextIsolation`, `sandbox` y sin `nodeIntegration` |
| Interfaz | HTML, CSS y JavaScript sin frameworks |
| Datos | IndexedDB + Dexie 3 (esquema v3, migración desde v1) |
| Gráficos | Chart.js 4 (empaquetado localmente) |
| Tipografías | Fraunces (display), Instrument Sans (UI) y JetBrains Mono (cifras) |
| Empaquetado | electron-builder, objetivo portable x64 |

### Seguridad

- CSP estricta: `script-src 'self'`, sin CDNs ni `eval`.
- Navegación externa bloqueada; solo se permite la app local.
- Permisos de sesión denegados por defecto.
- Guardado de archivos por IPC con diálogo nativo, sin exponer `fs` al renderer.
- Instancia única para evitar dos cajas escribiendo a la vez.

---

## 📁 Estructura

```text
SistemaPOS-Heladeria/
├── app/
│   ├── index.html          # Vistas, modales y sprite de iconos
│   ├── style.css           # Sistema visual, responsive e impresión
│   ├── js/
│   │   ├── db.js           # Esquema, migraciones, ventas, caja, reportes
│   │   ├── printer.js      # Capa de impresión y plantillas
│   │   └── app.js          # Controlador de la interfaz
│   └── vendor/             # Dexie, Chart.js y fuentes locales
├── main.js                 # Proceso principal de Electron
├── preload.js              # Puente seguro window.desktop
├── package.json            # Scripts y configuración de build
├── manual-heladeria-pos.md # Manual para el cajero
└── README.md
```

---

## 🚀 Desarrollo

Requisitos: Node.js 18 o superior y Windows para el portable.

```bash
npm install
npm start          # Abre la app con Electron
npm run build      # Genera el portable en dist/
```

El ejecutable se publica como `dist/HeladeriaTropicalPOS-2.0.0-portable.exe`.

### Migración desde la versión 1

Al abrir una base v1, la app:

1. Agrega `active`, `cost`, `minStock` y `createdAt` a los productos.
2. Completa categoría y costo de los detalles históricos.
3. Calcula `itemsCount`, `costTotal` y `profit` de las ventas antiguas.
4. Crea una sesión de caja abierta para no bloquear a los usuarios existentes.
5. Normaliza los códigos de producto en mayúsculas.

Los usuarios nuevos arrancan con la caja cerrada y 19 productos de ejemplo.

---

## 🧪 Estado de validación

- Prueba funcional en Electron: apertura de caja, venta, cambio, stock, reportes, recibo y modales.
- Prueba visual a 1366×768 y 1920×1080: sin desbordes horizontales ni errores de consola.
- Migración v1 → v2/v3 verificada con una base histórica.
- Comandas: envío, estados, historial y comanda impresa.
- Impresión: ticket 80 mm, comanda 58 mm, 2 copias y persistencia de ajustes.
- Ejecutable portable generado y abierto correctamente en Windows, con ícono propio.

---

<div align="center">

**Heladería Tropical POS** — Cúcuta, Norte de Santander  
<sub>Hecho con 🍨 para heladerías colombianas</sub>

</div>

---

## Autor

<table>
  <tr>
    <td width="112" align="center" valign="middle">
      <img src="docs/readme/javier.png" width="96" height="96" alt="Javier Valencia">
    </td>
    <td valign="middle">
      <strong>Javier Valencia</strong><br>
      <sub>ADMINISTRADOR AMBIENTAL · DATA ANALYST · COLOMBIA</sub><br><br>
      <em>POS e inventario para heladería: facturación, stock y reportes offline.</em>
    </td>
  </tr>
</table>

<p>
  <a href="https://javiervalencia.pro/"><img src="docs/readme/social/web.svg" width="44" height="44" alt="Sitio web"></a>&nbsp;&nbsp;<a href="https://github.com/Javiervalenciam"><img src="docs/readme/social/github.svg" width="44" height="44" alt="GitHub"></a>&nbsp;&nbsp;<a href="https://x.com/Javiervamo"><img src="docs/readme/social/x.svg" width="44" height="44" alt="X"></a>&nbsp;&nbsp;<a href="https://www.linkedin.com/in/javier-andres-valencia-moreno"><img src="docs/readme/social/linkedin.svg" width="44" height="44" alt="LinkedIn"></a>
</p>
