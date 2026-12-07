# Instalación y puesta en marcha controlada

## 1. Google Apps Script

Use un proyecto independiente y restringido, en https://script.google.com/home, no el proyecto operativo actual. No sustituya el código existente.

1. Cree un proyecto denominado BITALIS - Integración de prueba.
2. Copie el contenido de install/Code.gs en Code.gs. No agregue además los seis archivos individuales, pues duplicaría funciones.
3. En Configuración del proyecto, active la visualización de appsscript.json y copie install/appsscript.json. Los permisos son de lectura de Sheets y Drive, y solicitudes HTTPS externas.
4. Configure en Propiedades del script BITALIS_SOURCE_SPREADSHEET_ID con el ID de la hoja ROOTS V1, después de confirmar en el editor AppSheet que es el origen operativo. No ponga datos personales ni secretos en Git.
5. Ejecute manualmente auditAppSheetSource, reconcileAppSheetSource, classifyAppSheetCollections y assessAppSheetClientPilot; revise y autorice los permisos de lectura. No instale activadores ni publique como aplicación web.
6. Para auditAppSheetPhotoFiles configure BITALIS_PHOTO_ROOTS_JSON con un objeto que relacione las rutas originales exactas con IDs de carpetas Drive comprobados. Las rutas no verificadas deben quedar sin configurar. No adivine carpetas ni vincule imágenes por similitud.

## 2. Hostinger: entorno de pruebas

- Cree un sitio de staging separado, con una base MySQL aislada, un usuario de base de datos distinto y almacenamiento de medios independiente. No conecte el staging a la base de producción ni use un túnel a ella.
- Despliegue únicamente la rama de integración en staging. Antes, valide la compilación completa. Mantenga la aplicación productiva y su rama main intactas.
- Genere y valide el esquema MySQL con npm run prisma:mysql:validate y npm run prisma:mysql:generate. Aplique el esquema únicamente a la base desechable revisada. No ejecute db push en producción.
- Configure BITALIS_APPSHEET_PREFLIGHT_ENABLED=true y BITALIS_APPSHEET_PREFLIGHT_KEY con una clave aleatoria de 32 bytes (64 hex minúsculas), generada en un entorno privado. No reutilice JWT_SECRET ni claves de respaldo.
- Configure BITALIS_APPSHEET_QUEUE_STATUS_ENABLED=true solo si se han aplicado las tablas de integración al staging. No habilite flags de escritura piloto en producción.
- En Apps Script, configure BITALIS_PREFLIGHT_ORIGIN con el origen HTTPS exacto del staging (sin ruta) y BITALIS_PREFLIGHT_KEY con la misma clave privada. Ejecute testBitalisConnection. El resultado esperado es received=2, complete=1, needsReview=1, writes=0. No utilice datos de clientes para la prueba.
- Compruebe Menú administrador > Integración AppSheet. El indicador de API configurada no demuestra conectividad; confirme el resultado del script.

## 3. Respaldo de producción (requisito previo)

En GitHub, Settings > Secrets and variables > Actions, configure BITALIS_BACKUP_ENCRYPTION_KEY con una clave aleatoria segura de al menos 32 caracteres. Guarde una copia privada en un gestor de contraseñas; sin ella no podrá restaurar el respaldo. No envíe la clave por chat. Verifique la disponibilidad de HOSTINGER_DATABASE_URL sin exponer su valor. Habilite el workflow de respaldo desactivado desde Actions y revise la configuración antes de ejecutarlo en main. El cambio de preflight en la rama de integración aún no está publicado en main.

Verifique que el trabajo realmente generó, cifró, comprobó y guardó un archivo no vacío. Confirme que el artefacto puede descargarse, descifrarse y restaurarse únicamente en un destino aislado. Compare recuentos e integridad; proteja el respaldo y no publique datos. Restaure también la disponibilidad de monitoreo de producción. No considere un estado success con pasos omitidos como prueba de respaldo.

## 4. Criterios para continuar

No se autoriza importar clientes reales solo por instalar los componentes. El piloto de creación actual está restringido a MySQL local de pruebas; no existe aún un procesador de sincronización operativa en Hostinger. Antes de implementarlo, confirme respaldo/restauración, origen AppSheet, seguridad del staging, revisión de duplicados, mapeo de campos faltantes, política de acceso, reversión y autorización del piloto privado. Las fotografías requieren comprobación de existencia y coincidencia inequívoca; las finanzas requieren conciliación separada.

No fusionar automáticamente con main, ni activar triggers, ni iniciar migraciones de producción.
