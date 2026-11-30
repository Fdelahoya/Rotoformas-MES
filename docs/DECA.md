# DeCA en el MES Rotoformas

**DeCA · Transporte** está en el menú lateral de Google Sites del MES y se
abre en una pestaña nueva. Google Sites muestra la misma navegación a todos
sus visitantes. El enlace abre la aplicación web de Gestión del MES, que
requiere una cuenta Google verificada de `rotoformas.com`. Apps Script comprueba
la identidad al abrir `?modo=deca` y en cada operación. La vista de Producción
y trazabilidad no contiene otro enlace de menú a DeCA. El Pesaje abierto
directamente con una cuenta corporativa conserva su acceso.

El flujo emite un documento por envío de transporte público interior de mercancías,
antes de que empiece el servicio. Incluye cargador contractual, transportista
efectivo, origen y destino, naturaleza y peso de la mercancía, fecha y matrículas.
También admite magnitud alternativa justificada, autorización especial de
circulación cuando proceda, y observaciones. Se utiliza como documento de control
administrativo. La herramienta no incorpora firma contractual.

Cada emisión conserva en el alojamiento el PDF digital, su QR en SVG, los datos
estructurados y el registro de fecha, hora y cuenta emisora. El PDF lleva el QR
embebido y los metadatos de creación y modificación. El panel permite descargar
el PDF y el QR independiente. Entregar al conductor el PDF con QR antes de salir,
en formato electrónico o impreso. Para corregir un dato, abrir la última versión
en el historial, indicar el motivo y emitir la corrección. El sistema conserva
el PDF anterior, crea una URL y un QR nuevos, e identifica en el historial qué
documento ha sido sustituido. Entregar al conductor la última versión.

La URL de inspección es aleatoria y descarga el PDF directamente, sin iniciar
sesión. Quien reciba el enlace puede descargar ese PDF. Compartirlo por los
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

2. Respaldar el `index.php` vigente de `qr.rotoformas.com`. Subir el ZIP a la raíz
   del subdominio, extraer primero en una ubicación temporal y copiar completo
   `deca/` antes de sustituir `index.php`. El ZIP conserva las rutas de etiquetas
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
5. Emitir un envío de prueba claramente ficticio. Verificar en el sitio
   publicado la aparición del menú con una cuenta corporativa y su ausencia
   con una externa. Escanear ambos QR y comprobar que descargan el mismo PDF
   directamente desde el subdominio en un móvil sin sesión. Verificar también
   un QR existente de etiqueta y la emisión de una corrección.

Si se necesita desactivar nuevas emisiones, retirar `DECA_API_TOKEN` del
proyecto Apps Script y dejar operativos el repositorio y la descarga de los
PDF emitidos. El servicio de etiquetas conserva su credencial y sus registros.
