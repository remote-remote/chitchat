/**
 * chitchat for pi: what hooks/hooks.json and hooks/register.ts do for Claude Code, from pi's events.
 * The script does the work, given the same hook JSON Claude Code would give it.
 */
import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { chitchatArgs, commandText } from '../hooks/command.ts'
import { stripVoiceTags } from '../hooks/strip.ts'
import { PreToolText } from './pretool.ts'

const SCRIPT = fileURLToPath(new URL('../scripts/chitchat', import.meta.url))
const SESSIONS = join(process.env.XDG_STATE_HOME || join(homedir(), '.local/state'), 'chitchat', 'sessions')

type Run = { exitCode: number; stdout: string; stderr: string }
type Content = { type: string; text?: string }

/** The hooks.json guard: whether any session has speech on. */
function anyEnabled(): boolean {
  try {
    return readdirSync(SESSIONS).length > 0
  } catch {
    return false
  }
}

function textOf(content: Content[]): string {
  return content
    .filter(c => c.type === 'text' && c.text?.trim())
    .map(c => c.text)
    .join('\n\n')
}

export default function (pi: ExtensionAPI) {
  let session = ''
  /** The text of this run's last assistant message with text, and how the last assistant message stopped. */
  let lastText = ''
  let lastStop = ''
  const preTool = new PreToolText()

  /** Runs the script as this session. Never rejects: a hook that fails does nothing. */
  const run = (args: string[], input = ''): Promise<Run> =>
    new Promise(resolve => {
      const env: NodeJS.ProcessEnv = { ...process.env, PI_SESSION_ID: session }
      // A pi started from a Claude Code shell inherits its session, which the script would prefer.
      delete env.CLAUDE_CODE_SESSION_ID
      let stdout = ''
      let stderr = ''
      const child = spawn(SCRIPT, args, { env, stdio: ['pipe', 'pipe', 'pipe'] })
      child.stdout.on('data', d => (stdout += d))
      child.stderr.on('data', d => (stderr += d))
      child.on('error', err => resolve({ exitCode: 1, stdout, stderr: stderr || String(err) }))
      child.on('close', code => resolve({ exitCode: code ?? 1, stdout, stderr }))
      child.stdin.end(input)
    })

  const hook = async (name: string, event: Record<string, unknown> = {}): Promise<string> => {
    if (!session || !anyEnabled()) return ''
    const out = await run([name], JSON.stringify({ session_id: session, ...event }))
    return out.exitCode === 0 ? out.stdout : ''
  }

  const say = (texts: string[]) => {
    if (texts.length > 0 && session && anyEnabled()) void run(['pretool'], JSON.stringify(texts))
  }

  pi.on('session_start', async (_event, ctx) => {
    session = ctx.sessionManager.getSessionId()
  })

  // Answered here, not by the model, so it costs no turn.
  pi.registerCommand('chitchat', {
    description: 'Turn speech on or off for this session, or set its voice, speed, or name',
    handler: async (args, ctx) => {
      const result = await run(chitchatArgs(args ?? ''))
      ctx.ui.notify(commandText(result), result.exitCode === 0 ? 'info' : 'error')
    },
  })

  pi.registerMarkdownTransformer((markdown, { messageType }) =>
    messageType === 'assistant' ? stripVoiceTags(markdown) : markdown,
  )

  // UserPromptSubmit: cuts the session's speech, and asks for replies that read well aloud.
  pi.on('before_agent_start', async event => {
    const out = (await hook('prompt', { prompt: event.prompt })).trim()
    if (out) return { systemPrompt: `${event.systemPrompt}\n\n${out}` }
  })

  pi.on('agent_start', async () => {
    lastText = ''
    lastStop = ''
  })

  // Text written before a tool call is spoken as the call starts.
  pi.on('message_update', async event => {
    say(preTool.read(event.assistantMessageEvent))
  })

  pi.on('message_end', async event => {
    const message = event.message
    if (message.role !== 'assistant') return
    const content = message.content as Content[]
    say(preTool.end(content))
    lastText = textOf(content) || lastText
    lastStop = message.stopReason
  })

  // Stop. agent_settled fires once pi has no retry, compaction, or queued message left. Claude Code runs no Stop
  // hook for a turn cut off or failed, so neither does this.
  pi.on('agent_settled', async () => {
    if (lastStop === 'aborted' || lastStop === 'error') return
    await hook('hook', { last_assistant_message: lastText })
  })

  // SessionEnd. A reload keeps the same session, so it keeps its speech settings too.
  pi.on('session_shutdown', async event => {
    if (event.reason !== 'reload') await hook('end')
  })
}
