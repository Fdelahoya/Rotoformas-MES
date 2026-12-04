# Pedidos pendientes (Producción y trazabilidad)

- La vista privada muestra solo referencias pendientes con gestión por lotes. La lista vuelve a consultar Holded al abrir la pestaña Pedidos pendientes o pulsar Actualizar.
- Los renglones del pedido se muestran por separado, con sus descripciones (por ejemplo, los colores). Antes de confirmar **Crear OF**, se muestra el resumen que quedará en fabricación. La OF sigue teniendo un renglón y un lote por SKU; las descripciones y cantidades de los renglones comerciales se conservan como indicaciones.
- **Ocultar en MES** quita ese renglón de la lista normal y de la propuesta de nueva OF. **Mostrar ocultas** permite restaurarlo. Es un ajuste compartido del MES: no modifica los pedidos, reservas ni existencias de Holded y no reabre, deshace ni altera ninguna OF existente.
- Si el pedido o una exclusión cambian entre la revisión y el guardado, se exige actualizar la vista antes de crear la OF. Si Holded no permite identificar con certeza a qué renglón de un mismo SKU corresponde un envío parcial, no se asigna el saldo por posición ni se crea la OF a partir de esa propuesta.
- Validar con datos ficticios primero; no publicar este cambio sobre un proyecto Apps Script sin comparar antes con la versión privada activa y conservar las otras funciones y despliegues.
