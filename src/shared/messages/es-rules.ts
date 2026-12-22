import type { enRules } from './en-rules'

// Spanish, neutral (tú / imperative), so it reads the same in Spain and Latin America.
export const esRules: Record<keyof typeof enRules, string> = {
  // import dialog
  'import.addedOne': 'Se añadió {n} tarjeta.',
  'import.addedMany': 'Se añadieron {n} tarjetas.',
  'import.skipped': '{n} ya estaban en el tablero.',
  'import.title': 'Importar incidencias de GitLab',
  'import.description':
    'Busca incidencias abiertas con la CLI de GitLab (glab). Las tarjetas que elijas se añaden al final de una columna y no inician ninguna de sus reglas: mueve una tarjeta para iniciarlas.',
  'import.importN': 'Importar {n}',
  'import.import': 'Importar',
  'import.host': 'Servidor de GitLab (opcional)',
  'import.query': 'Busca o pega la dirección de una incidencia',
  'import.mine': 'Solo incidencias asignadas a mí',
  'import.searching': 'Buscando…',
  'import.search': 'Buscar',
  'import.none': 'No se encontraron incidencias abiertas.',
  'import.found': 'Incidencias encontradas',
  'import.onBoard': 'Ya en el tablero',
  'import.truncated': 'Solo se muestran las 20 primeras. Acota la búsqueda para ver otras.',
  'import.column': 'Añadir a la columna',
  // rules dialog and list
  'rules.stale':
    'Esta regla se cambió en otro sitio, así que se descartó tu edición sin guardar. El formulario muestra la regla tal como está ahora.',
  'rules.intro':
    'Cada regla activada inicia su agente con cada tarjeta que se mueve a {name}, una tarjeta cada vez. Una regla desactivada no inicia nada y sus ejecuciones en cola se omiten.',
  'rules.add': 'Añadir regla',
  'rules.edit': 'Editar {name}',
  'rules.newIn': 'Nueva regla en {name}',
  'rules.none': 'Todavía no hay reglas.',
  'rules.on': 'Activada',
  'rules.off': 'Desactivada',
  'rules.editNamed': 'Editar {name}',
  'rules.deleteNamed': 'Eliminar {name}',
  'rules.deleteAsk': '¿Eliminar {name}?',
  'rules.deleteThis': '¿Eliminar esta regla?',
  'rules.queuedOne': 'Su ejecución en cola se descarta.',
  'rules.queuedMany': 'Sus {n} ejecuciones en cola se descartan.',
  // rule form
  'ruleForm.workspaceId': 'El id del workspace',
  'ruleForm.projectId': 'El id del proyecto',
  'ruleForm.loading': 'Cargando…',
  'ruleForm.chooseWorkspace': 'Elige un workspace',
  'ruleForm.chooseProject': 'Elige un proyecto',
  'ruleForm.notListed': '{id} (Orca no lo lista)',
  'ruleForm.workspacesFailed': 'Orca no pudo listar los workspaces; escribe el id.',
  'ruleForm.projectsFailed': 'Orca no pudo listar los proyectos git; escribe el id.',
  'ruleForm.noWorkspaces': 'Orca no lista ningún workspace; escribe el id.',
  'ruleForm.noProjects': 'Orca no lista ningún proyecto git; escribe el id.',
  'ruleForm.agentHint': 'El id del agente, como lo nombra Orca.',
  'ruleForm.agentsFailed':
    'Orca no pudo listar sus agentes; escribe el id del agente como lo nombra Orca.',
  'ruleForm.agentsListed':
    'Sugeridos: los agentes que Orca lista en el workspace activo. Puedes escribir cualquier id de agente.',
  'ruleForm.listsFailed':
    'No se pudieron listar los workspaces, proyectos y agentes de Orca: {reason} Escribe los ids a mano.',
  'ruleForm.name': 'Nombre',
  'ruleForm.bot': 'Bot (opcional)',
  'ruleForm.botHint':
    'La regla se ejecuta en la carpeta propia del bot, así que trabaja con sus propios archivos. Elegir un bot fija el agente y el workspace de abajo.',
  'ruleForm.noBot': 'Sin bot',
  'ruleForm.agent': 'Agente',
  'ruleForm.prompt': 'Prompt',
  'ruleForm.promptHint':
    'Lo que debe hacer el agente. El título y la descripción de la tarjeta van después.',
  'ruleForm.runsIn': 'Se ejecuta en',
  'ruleForm.existing': 'Un workspace existente, en una terminal nueva',
  'ruleForm.new': 'Un workspace nuevo por cada tarjeta',
  'ruleForm.workspace': 'Workspace',
  'ruleForm.project': 'Proyecto',
  'ruleForm.host': 'Servidor (opcional)',
  'ruleForm.hostHint': 'Dónde está el proyecto, si Orca tiene más de un servidor.',
  'ruleForm.template': 'Nombre del workspace (opcional)',
  'ruleForm.templateHint': '{title} se sustituye por el título de la tarjeta.',
  'ruleForm.on': 'Activada: las tarjetas que se muevan a {name} la inician',
  'target.bot': 'Como el bot {name}',
  'target.workspace': 'En el workspace {name}',
  'target.project': 'En un workspace nuevo de {name}'
  // @end
}
