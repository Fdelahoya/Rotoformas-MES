# DeCA en el MES Rotoformas

**DeCA** está en el menú lateral del MES y abre una página interna en la misma
pestaña. El formulario se muestra dentro de Google Sites con la barra lateral
a la vista. Google Sites muestra la misma navegación a todos sus visitantes.
El formulario y el historial requieren una cuenta Google verificada de
`rotoformas.com`. Apps Script comprueba la identidad al abrir `?modo=deca`
y en cada operación. El menú de Producción y trazabilidad no incluye un enlace
a DeCA. El Pesaje abierto directamente con una cuenta corporativa conserva su
acceso.

[Página publicada de DeCA](https://sites.google.com/rotoformas.com/estandarizacion/deca)

El flujo emite un documento por envío de transporte público interior de mercancías,
antes de que empiece el servicio. Incluye cargador contractual, transportista
efectivo, origen y destino, naturaleza y peso de la mercancía, fecha y matrículas.
También admite magnitud alternativa justificada, autorización especial de
circulación cuando proceda, y observaciones. Se utiliza como documento de control
administrativo. La herramienta no incorpora firma contractual.

En la parte superior del formulario, **Cargador contractual guardado**
rellena los datos del cargador y **Transportista y matrícula guardados**
permite elegir un vehículo con el transportista asociado cuando esté disponible.
La opción **Introducir datos manualmente** permite introducir el transportista y la matrícula.
Los catálogos se comparten entre las cuentas autorizadas y se actualizan al
emitir un DeCA. Para guardar una matrícula sin emitir un documento, usar
**Guardar matrícula del vehículo**. El resto de los datos del envío se
introduce en cada documento.

Cada emisión conserva en el alojamiento el PDF digital, su QR en SVG, los datos
estructurados y el registro de fecha, hora y cuenta emisora. El PDF lleva el QR
embebido y los metadatos de creación y modificación. El panel permite descargar
el PDF y el QR independiente. Entregar al conductor el PDF con QR antes de salir,
en formato electrónico o impreso. Para corregir un dato, abrir la última versión
en el historial, indicar el motivo y emitir la corrección. El sistema conserva
el PDF anterior, crea una URL y un QR nuevos, e identifica en el historial qué
documento ha sido sustituido. Entregar al conductor la última versión.

La URL de inspección es aleatoria y entrega directamente el PDF, sin iniciar
sesión. Los navegadores con visor PDF integrado pueden mostrarlo en la pestaña.
El botón **Descargar PDF** del MES solicita el mismo archivo como descarga. Compartirlo por los
canales habituales del transporte. Los enlaces no caducan automáticamente y el
sistema no elimina documentos. Tanto el cargador contractual como el
transportista efectivo deben conservar o poder descargar la documentación
durante al menos un año. Incluir el repositorio en las copias de seguridad.
Referencias [Orden FOM/2861/2012, art. 6](https://www.boe.es/buscar/act.php?id=BOE-A-2013-154#a6)
y [Resolución de 5 de junio de 2026](https://www.boe.es/eli/es/res/2026/06/05/(2)/con).

## Despliegue

1. Con PHP 8.1 o posterior y las extensiones `curl` y `pdo_sqlite`, generar la
   actualización desde la raíz del repositorio.

   ```sh
   composer install --working-dir=short-links/deca --no-dev --no-interaction
   python short-links/build_deca_package.py /ruta/rotoformas-deca-update.zip
   ```

2. Respaldar el `index.php` vigente de `qr.rotoformas.com` fuera de su raíz
   pública. Subir y extraer el ZIP en una carpeta temporal privada. Copiar la
   carpeta `deca/` completa a la raíz del subdominio y sustituir el
   `index.php` de esa raíz al final. El ZIP conserva las rutas de etiquetas
   y no incluye `config.php`, `.htaccess`, `php.ini` ni `links.json`.
3. Crear `rotoformas-deca-private` como directorio hermano de la raíz del
   subdominio (permisos 0700). Crear dentro `config.php` (0600), propiedad
   del usuario que ejecuta PHP, con el hash SHA-256 de una clave DeCA propia
   de 64 caracteres hexadecimales. Ejemplo de estructura.

   ```php
   <?php
   return ['token_sha256' => 'HASH_SHA256_DE_LA_CLAVE_DECA'];
   ```

   Generar la clave con un generador criptográfico, por ejemplo `openssl rand -hex 32`.
   Guardarla en el gestor de credenciales y en la propiedad de script
   `DECA_API_TOKEN` del proyecto MES. Reutilizar la configuración ya instalada
   de TLS del dominio, verificando TLS 1.2 o superior. Respaldar la carpeta
   privada DeCA mediante el mecanismo de copia coherente de SQLite o con el
   servicio detenido. Nunca guardar el ZIP en un lugar públicamente accesible.
4. Publicar una nueva versión del proyecto Apps Script en los despliegues del
   MES que sirven Producción y Pesaje, conservando sus IDs, audiencia e
   identidad de ejecución. Confirmar que Google facilita `Session.getActiveUser()`
   para empleados del dominio en esos despliegues y desde Google Sites. No se
   usa la identidad del propietario como sustituto.
5. En el editor de Google Sites, abrir **Páginas** y crear una **Inserción de
   página completa** llamada **DeCA**. Desde **Insertar → Por URL**, añadir la
   URL corporativa del despliegue **Gestión** con `?modo=deca`. Ocultar el enlace
   externo anterior en la navegación si existe y publicar el sitio. Este paso
   se realiza en Google Sites. La PR versiona la aplicación y las instrucciones
   de integración.
6. Verificar que el menú lateral abre **DeCA** en la misma pestaña y que una
   cuenta corporativa puede acceder al formulario y al historial. Comprobar
   que una cuenta externa no puede abrir la herramienta. Emitir un envío de
   prueba claramente ficticio. Escanear ambos QR y comprobar que entregan el mismo PDF
   directamente desde el subdominio en un móvil sin sesión. Comprobar la vista en un
   navegador con visor PDF integrado y la descarga desde el botón del MES. Verificar también
   un QR existente de etiqueta y la emisión de una corrección.

Si se necesita desactivar nuevas emisiones, retirar `DECA_API_TOKEN` del
proyecto Apps Script y dejar operativos el repositorio y la descarga de los
PDF emitidos. El servicio de etiquetas conserva su credencial y sus registros.

Para actualizar la visualización de los PDF en una instalación existente,
sustituir primero `deca/index.php` en la raíz del subdominio. Después publicar
`DecaPage.html` en el despliegue existente de Apps Script para actualizar el
botón **Descargar PDF**. Los QR emitidos apuntan a la misma URL de siempre.
