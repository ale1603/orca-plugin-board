import type { enCore } from './en-core'

// Spanish, neutral (tú / imperative), so it reads the same in Spain and Latin America.
export const esCore: Record<keyof typeof enCore, string> = {
  // the default columns of a new board
  'default.todo': 'Por hacer',
  'default.doing': 'En progreso',
  'default.review': 'En revisión',
  'default.done': 'Hecho',
  // refusals of a command
  'refuse.cardsFull': 'El tablero está lleno (máximo {max} tarjetas).',
  'refuse.noSlotInColumn': 'Esa posición no existe en la columna.',
  'refuse.cardThere': 'La tarjeta ya está ahí.',
  'refuse.cardBusy':
    'Esta tarjeta tiene una ejecución en curso. Descártala antes en Ejecuciones, dentro de la tarjeta.',
  'refuse.columnExists': 'Ya existe una columna con ese nombre.',
  'refuse.columnsFull': 'El tablero está lleno (máximo {max} columnas).',
  'refuse.noSlotOnBoard': 'Esa posición no existe en el tablero.',
  'refuse.columnThere': 'La columna ya está ahí.',
  'refuse.lastColumn': 'No se puede eliminar la última columna.',
  'refuse.moveIntoDeleted': 'Las tarjetas no se pueden mover a la columna que se está eliminando.',
  'refuse.ruleExists': 'Esta columna ya tiene una regla con ese nombre.',
  'rules.full': 'Una columna admite como máximo {max} reglas.',
  'refuse.nothingToUpdate': 'No hay nada que actualizar.',
  'refuse.runNotFound': 'No se encontró la ejecución.',
  'refuse.retryState': 'Solo se pueden reintentar las ejecuciones fallidas o desconocidas.',
  'refuse.retryRuleOff': 'La regla está desactivada; actívala para reintentar.',
  'refuse.alreadyRetried': 'Esta ejecución ya se reintentó.',
  'refuse.alreadyDismissed': 'Esta ejecución ya está descartada.',
  'refuse.cardNotFound': 'No se encontró la tarjeta.',
  'refuse.columnNotFound': 'No se encontró la columna.',
  'refuse.ruleNotFound': 'No se encontró la regla.',
  'refuse.queueFull': 'Hay demasiadas ejecuciones en cola; descarta algunas o espera.',
  'refuse.importRoom': 'El tablero tiene sitio para {n} tarjetas más (máximo {max}).',
  // checks of a field; {what} is one of the subjects below
  'field.object': '{what} debe ser un objeto.',
  'field.notAllowed': 'El comando tiene un campo que no está permitido.',
  'field.badId': '{what} no tiene un id válido.',
  'field.text': '{what} debe ser texto.',
  'field.empty': '{what} no puede quedar en blanco.',
  'field.control': '{what} no admite caracteres de control ni marcas de dirección del texto.',
  'field.tooLong': '{what} supera el máximo de {max} caracteres.',
  'field.position': 'La posición debe ser un número entero, cero o más.',
  'field.flag': '{what} solo admite verdadero o falso.',
  'field.webAddress': '{what} debe ser una dirección web de {max} caracteres como máximo.',
  'field.httpAddress': '{what} debe ser una dirección http o https.',
  'subject.cardLink': 'El enlace de la tarjeta',
  'subject.cardLinkName': 'El nombre del enlace de la tarjeta',
  'subject.column': 'La columna',
  'subject.card': 'La tarjeta',
  'subject.rule': 'La regla',
  'subject.cardTitle': 'El título de la tarjeta',
  'subject.columnName': 'El nombre de la columna',
  'subject.ruleName': 'El nombre de la regla',
  'subject.agent': 'El agente',
  'subject.prompt': 'El prompt',
  'subject.enabled': 'El ajuste de activación',
  'subject.nameTemplate': 'La plantilla del nombre',
  'subject.workspace': 'El workspace',
  'subject.project': 'El proyecto',
  'subject.host': 'El servidor',
  'subject.ruleTarget': 'El destino de la regla',
  'subject.command': 'El comando',
  'subject.run': 'La ejecución',
  'subject.description': 'La descripción',
  'template.onlyTitle': 'La plantilla del nombre solo admite {title}.',
  'target.mustBe': 'El destino de la regla debe ser un workspace existente o uno nuevo.',
  'command.unknown': 'Comando desconocido.',
  // worker: the board's notices, reasons and failures
  'notice.newerVersion':
    'Este tablero lo guardó una versión más reciente del plugin. Actualiza el plugin para abrirlo; hasta entonces no se muestra y no se cambia nada.',
  'notice.recoveredNoCopy':
    'El tablero guardado estaba dañado ({reason}) y no había sitio para conservar una copia. Se empezó un tablero nuevo.',
  'notice.recovered':
    'El tablero guardado estaba dañado ({reason}). Se conserva una copia en «{key}» y se empezó un tablero nuevo.',
  'notice.runsDroppedOne':
    'Se descartó una ejecución en cola porque su tarjeta o columna ya no existe.',
  'notice.runsDroppedMany':
    'Se descartaron {n} ejecuciones en cola porque su tarjeta o columna ya no existe.',
  'notice.unverifiedRuns':
    'Orca no dio la lista completa de sus workspaces, así que las ejecuciones que estaban en curso conservan ese estado. Descarta las que ya hayan terminado.',
  'notice.stopping': 'El plugin se está cerrando.',
  'notice.unexpected': 'El tablero tuvo un error inesperado. Inténtalo de nuevo.',
  'store.notLoaded': 'El tablero aún no se ha cargado.',
  'store.appeared':
    'No se pudo leer el tablero guardado cuando arrancó el plugin, así que no se cambió nada. Desactiva y vuelve a activar el plugin en Ajustes → Plugins para abrirlo.',
  'store.invalid': 'No se guardó el tablero porque no es válido: {reason}',
  'service.readOnly': 'El tablero es de solo lectura.',
  'budget.fullAdd':
    'El tablero está lleno. Elimina las tarjetas o reglas que ya no necesites y vuelve a intentarlo.',
  'budget.fullEdit':
    'El tablero es demasiado grande para guardar este cambio. Elimina las tarjetas que ya no necesites y vuelve a intentarlo.',
  'descStore.noRoom':
    'No queda sitio para descripciones. Acorta o elimina alguna y vuelve a intentarlo.',
  'descStore.damaged': 'La descripción guardada está dañada.',
  'descStore.badSeq': 'El número de guardado de la descripción no es válido.',
  'storage.failed': 'No se pudo {what}. Inténtalo de nuevo.',
  'storage.readBoard': 'leer el tablero guardado',
  'storage.keepCopy': 'conservar una copia del tablero dañado',
  'storage.listKeys': 'listar las claves guardadas',
  'storage.deleteCopy': 'eliminar una copia antigua',
  'storage.saveBoard': 'guardar el tablero',
  'storage.readDescription': 'leer la descripción',
  'storage.saveDescription': 'guardar la descripción',
  'storage.deleteDescription': 'eliminar la descripción',
  'storage.deleteOld': 'eliminar una descripción antigua',
  'storage.readOne': 'leer una descripción',
  // worker: runs
  'run.outcomeUnknown': 'El agente terminó, pero Orca no dijo si tuvo éxito.',
  'run.outcome': 'El agente terminó con el resultado «{outcome}».',
  'run.workspaceRemoved': 'Se eliminó el workspace.',
  'run.pluginStopped':
    'El plugin se detuvo mientras se iniciaba esta ejecución; puede que el agente se iniciara o no. Reintenta si no lo hizo.',
  'run.terminalGone': 'La terminal o el workspace de esta ejecución ya no existe.',
  'run.openNone': 'Esta ejecución no tiene ningún agente que mostrar en Orca.',
  'run.openFailed': 'Orca no pudo mostrar este agente. Puede que su terminal se haya cerrado.',
  'run.ruleDisabled': 'Regla desactivada',
  'run.cardRemoved': 'Tarjeta eliminada',
  'launch.retryLater': 'Reintenta en un momento.',
  'launch.retryIn': 'Reintenta en {s} s.',
  'launch.unknown':
    'Orca no confirmó si el agente se inició ({code}). Comprueba Orca y reintenta si no lo hizo.',
  'launch.notPermitted':
    'Orca no permitió que este plugin inicie agentes. Revisa los permisos del plugin en Orca y reintenta.',
  'launch.rateLimited': 'Orca está limitando cuántas peticiones puede hacer el plugin. {retry}',
  'launch.unknownAgent':
    'Orca no conoce el agente «{agent}». Corrige el agente en la regla y reintenta.',
  'launch.setupScript':
    'El script de configuración de este proyecto necesita una decisión en Orca. Crea una vez un workspace en ese proyecto desde Orca, elige qué hacer con el script y reintenta.',
  'launch.noWorkspace':
    'El workspace de esta regla ya no existe. Elige otro en la regla y reintenta.',
  'launch.noProject': 'El proyecto de esta regla ya no existe. Elige otro en la regla y reintenta.',
  'launch.failed': 'Orca no pudo iniciar el agente: {reason}',
  // worker: GitLab
  'glab.notFound':
    'No se encontró glab. Instala la CLI de GitLab, inicia sesión con ella y vuelve a intentarlo.',
  'glab.timeout':
    'GitLab no respondió en {s} segundos. Comprueba la conexión y vuelve a intentarlo.',
  'glab.refused': 'GitLab rechazó la petición: {line}',
  'glab.failed': 'glab falló. Inténtalo de nuevo.',
  'gitlab.badHost': 'El servidor de GitLab no es un nombre de servidor válido.',
  'gitlab.needSearch':
    'Escribe una búsqueda, pega la dirección de una incidencia o marca «Solo incidencias asignadas a mí».',
  'gitlab.notJson': 'GitLab respondió con algo que no es JSON.',
  'gitlab.gone': 'Esas incidencias ya no figuran en la lista. Vuelve a buscar.',
  'import.noText': '{n} de las tarjetas se añadieron sin su texto. {reason}'
  // @end
}
