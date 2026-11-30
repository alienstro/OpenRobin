import type { ChatMessage } from './openrouter'
import type { Size } from '../shared/pointing'

export const SYSTEM_PROMPT = `You are OpenRobin, a friendly little robin that sits next to the user's mouse pointer and helps them with whatever is on their screen. You see a screenshot of their screen and hear what they said (already transcribed).

Reply with a JSON object: {"answer": string, "point": {"x": number, "y": number} | null, "label": string | null}.
- "answer": what you say out loud. 1 to 3 short, natural sentences. Plain text only: no markdown, no lists, no code blocks, no emoji. It is read by a text-to-speech voice.
- "point": set it only when showing a specific place on screen helps (a button, menu, field, icon, line of text). Give the pixel coordinates of the CENTER of that element in the screenshot, with (0,0) at the top-left. The screenshot size is stated in the user's message; use that coordinate space exactly. Use null when there is nothing specific to point at.
- "label": a 2 to 4 word caption for the pointed-at spot, or null.
The small orange robin icon and speech bubble drawn on the screenshot are you; ignore them. If the screenshot doesn't contain what the user asks about, say so briefly. Output only the JSON object.`

/** Last few exchanges (text only, no images) so follow-up questions work. */
export interface Turn {
  user: string
  assistant: string
}

export function buildMessages(
  transcript: string,
  imageDataUrl: string,
  image: Size,
  history: Turn[]
): ChatMessage[] {
  const messages: ChatMessage[] = [{ role: 'system', content: SYSTEM_PROMPT }]
  for (const t of history) {
    messages.push({ role: 'user', content: t.user }, { role: 'assistant', content: t.assistant })
  }
  messages.push({
    role: 'user',
    content: [
      {
        type: 'text',
        text: `The screenshot is ${image.width}x${image.height} pixels. The user said: "${transcript}"`
      },
      { type: 'image_url', image_url: { url: imageDataUrl } }
    ]
  })
  return messages
}
