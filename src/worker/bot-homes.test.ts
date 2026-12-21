import { describe, expect, it } from 'vitest'
import { createFakeSystem } from '../../test/fake-system'
import { listBots } from './bot-homes'
import type { WorkspaceInfo } from './host-port'

const workspace = (id: string, name: string, path?: string): WorkspaceInfo => ({
  id,
  name,
  projectId: null,
  hostId: null,
  ...(path === undefined ? {} : { path })
})

describe('the bots among the workspaces Orca lists', () => {
  it('takes the folders under .orca/bots, on either kind of path, with the agent bot.json names', async () => {
    const system = createFakeSystem()
    system.file('C:\\Users\\ana\\.orca\\bots\\reviewer/bot.json', '{ "agent": "claude" }')
    system.file('/home/ana/.orca/bots/planner/bot.json', '{ "agent": "codex", "name": "x" }')

    const bots = await listBots(
      [
        workspace('folder:1', 'reviewer', 'C:\\Users\\ana\\.orca\\bots\\reviewer'),
        workspace('folder:2', 'planner', '/home/ana/.orca/bots/planner'),
        workspace('ws-main', 'main', '/home/ana/code/app'),
        workspace('ws-bots', 'bots', '/home/ana/code/bots/tools'),
        workspace('ws-nopath', 'unknown')
      ],
      system.port.readText
    )

    expect(bots).toEqual([
      { name: 'reviewer', workspaceId: 'folder:1', agent: 'claude' },
      { name: 'planner', workspaceId: 'folder:2', agent: 'codex' }
    ])
  })

  it('still lists a bot whose bot.json is missing, damaged or names no usable agent', async () => {
    const system = createFakeSystem()
    system.file('/h/.orca/bots/b/bot.json', 'not json')
    system.file('/h/.orca/bots/c/bot.json', '{ "agent": 7 }')
    system.file('/h/.orca/bots/d/bot.json', `{ "agent": "${'x'.repeat(65)}" }`)

    const bots = await listBots(
      [
        workspace('1', 'a', '/h/.orca/bots/a'),
        workspace('2', 'b', '/h/.orca/bots/b'),
        workspace('3', 'c', '/h/.orca/bots/c'),
        workspace('4', 'd', '/h/.orca/bots/d')
      ],
      system.port.readText
    )

    expect(bots.map((bot) => bot.agent)).toEqual([null, null, null, null])
    expect(bots.map((bot) => bot.workspaceId)).toEqual(['1', '2', '3', '4'])
  })

  it('lists at most fifty', async () => {
    const many = Array.from({ length: 60 }, (_, index) =>
      workspace(`w${index}`, `bot ${index}`, `/h/.orca/bots/b${index}`)
    )
    expect(await listBots(many, createFakeSystem().port.readText)).toHaveLength(50)
  })
})
