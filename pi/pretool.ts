/** The parts of pi's assistant message and stream events this reads. */
type Content = { type: string; text?: string }
type StreamEvent = { type: string; partial?: { content: Content[] } }

/**
 * The text blocks of a streaming assistant message, handed over when a tool call
 * begins, so text written before a call is spoken as the call starts.
 */
export class PreToolText {
  private taken = new Set<number>()

  /** Reads a stream event; at the start of a tool call, returns the text not yet handed over. */
  read(event: StreamEvent): string[] {
    if (event.type === 'start') this.taken.clear()
    return event.type === 'toolcall_start' && event.partial ? this.take(event.partial.content) : []
  }

  /** At the end of a message with tool calls, returns its text not yet handed over. */
  end(content: Content[]): string[] {
    const texts = content.some(c => c.type === 'toolCall') ? this.take(content) : []
    this.taken.clear()
    return texts
  }

  private take(content: Content[]): string[] {
    const texts: string[] = []
    content.forEach((c, i) => {
      if (c.type !== 'text' || this.taken.has(i)) return
      this.taken.add(i)
      if (c.text?.trim()) texts.push(c.text)
    })
    return texts
  }
}
