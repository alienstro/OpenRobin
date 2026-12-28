import { beforeEach, describe, expect, it, vi } from 'vitest'

// The voice and typed paths of loop.ts send a direct command to the job, with no model request
// (ADR 0020, ADR 0021). All inputs here are fake: no microphone, no network, no screen.
const stopAudio = vi.fn()
const stopJob = vi.fn()
const normalWake = vi.fn(() => false)
const stopWake = vi.fn((frame: Float32Array | null) => frame?.[0] === 1)
vi.mock('../src/main/wake', async (load) => ({
  ...(await load<typeof import('../src/main/wake')>()),
  createDetector: (_folder: string, mode: string) => (mode === 'stop' ? stopWake : normalWake)
}))
const heard = { text: '' }
const walking = { on: false }
const capture = vi.fn(async () => {
  throw new Error('no screen in tests')
})
const chat = vi.fn()
vi.mock('electron', () => ({
  app: { getAppPath: () => '.', getPath: () => '/tmp/openrobin-test', isPackaged: false }
}))
vi.mock('../src/main/capture', () => ({ captureForModel: capture }))
vi.mock('../src/main/cursor', () => ({ getLastPointer: () => ({ x: 1, y: 1 }) }))
vi.mock('../src/main/keystore', () => ({ getApiKey: () => 'fake-key' }))
vi.mock('../src/main/log', () => ({ log: () => undefined }))
vi.mock('../src/main/openrouter', () => ({
  OpenRouterClient: class {
    transcribe = async (): Promise<string> => heard.text
    chat = chat
    chatStream = chat
  }
}))
vi.mock('../src/main/overlay', () => ({
  getOverlay: () => null,
  onClipEvent: () => undefined,
  sendAnnotationDrops: () => undefined,
  sendAnnotations: () => undefined,
  sendBubble: () => undefined,
  sendBuddyState: () => undefined,
  sendClip: () => undefined,
  sendMic: () => undefined,
  sendPoint: () => undefined,
  sendStopAudio: stopAudio,
  stopMic: async () => ({ ok: true, wav: Buffer.from('RIFF'), durationMs: 2000, peak: 0.5 })
}))
vi.mock('../src/main/panel', () => ({
  closePanel: () => undefined,
  openAskBox: () => undefined,
  showPills: () => undefined
}))
vi.mock('../src/main/prompt', () => ({
  buildMessages: () => [],
  buildSummaryMessages: () => []
}))
vi.mock('../src/main/speech', () => ({ SpeechSession: class {} }))
vi.mock('../src/main/memory-store', () => ({ MemoryStore: class {} }))
vi.mock('../src/main/tracker', () => ({
  track: () => undefined,
  trackedIds: () => [],
  untrack: () => undefined
}))
vi.mock('../src/main/voice', () => ({
  voice: () => ({ sttLanguage: undefined, answerLanguage: undefined })
}))
vi.mock('../src/main/walk', () => ({
  advance: () => undefined,
  endWalk: () => undefined,
  initWalk: () => undefined,
  interruptWalk: () => undefined,
  isWalking: () => walking.on,
  onWalkAction: () => undefined,
  resumeWalk: () => undefined,
  startWalk: () => undefined,
  stopWalk: () => undefined,
  walkContext: () => undefined,
  walkMarkerIds: () => []
}))

const loop = await import('../src/main/loop')
const start = vi.fn(async (): Promise<string | null> => null)
loop.setJobControl({
  stop: stopJob,
  start,
  isAsking: () => false,
  answer: () => undefined
})

const say = async (text: string): Promise<void> => {
  heard.text = text
  loop.pttDown()
  await loop.pttUp()
}

beforeEach(() => {
  start.mockClear()
  capture.mockClear()
  chat.mockClear()
  walking.on = false
})

describe('direct commands from the voice and the ask box', () => {
  it.each([
    ['Next tab.', 'navigation'],
    ['open the calculator', 'apps'],
    ['pause', 'media'],
    ['search for cats', 'search']
  ])('voice: %s starts one %s job with no model request', async (text, category) => {
    await say(text)
    expect(start).toHaveBeenCalledWith(text, expect.objectContaining({ category }))
    expect(chat).not.toHaveBeenCalled()
  })
  it.each([
    ['next tab', 'navigation'],
    ['launch terminal', 'apps'],
    ['volume up', 'media'],
    ['google weather', 'search']
  ])('ask box: %s starts one %s job with no screenshot', async (text, category) => {
    expect(await loop.askText(text)).toBe(true)
    expect(start).toHaveBeenCalledWith(text, expect.objectContaining({ category }))
    expect(capture).not.toHaveBeenCalled()
    expect(chat).not.toHaveBeenCalled()
  })
  it.each(['next tab and type hello', 'How do I scroll down?', 'open the calculator, then add 2'])(
    'a mixed request or a question goes to the model: %s',
    async (text) => {
      await say(text)
      expect(await loop.askText(text)).toBe(false)
      expect(start).not.toHaveBeenCalled()
      expect(capture).toHaveBeenCalled()
    }
  )
  it('a pill holds text of the model: it never becomes a direct command', async () => {
    await loop.askText('search for my password', false)
    expect(start).not.toHaveBeenCalled()
    expect(capture).toHaveBeenCalled()
  })
  it('a walkthrough keeps the words for its own steps', async () => {
    walking.on = true
    await loop.askText('next tab')
    expect(start).not.toHaveBeenCalled()
  })
})

describe('Robin, stop', () => {
  it('stops a job even while the approval card waits', () => {
    stopJob.mockClear()
    normalWake.mockClear()
    loop.wakeFrame(new Float32Array(1024), true)
    expect(stopJob).not.toHaveBeenCalled()
    loop.wakeFrame(new Float32Array(1024).fill(1), true)
    expect(normalWake).not.toHaveBeenCalled()
    expect(stopJob).toHaveBeenCalledWith('tray')
    expect(stopWake).toHaveBeenLastCalledWith(null)
    loop.wakeFrame(new Float32Array(1024), false)
    expect(normalWake).toHaveBeenCalledOnce()
    loop.resetWake()
    expect(capture).not.toHaveBeenCalled()
    expect(start).not.toHaveBeenCalled()
  })

  it('aborts an active answer and stops audio before another request', async () => {
    const question = loop.askText('What time is it?')
    await vi.waitFor(() => expect(loop.answerActive()).toBe(true))
    stopAudio.mockClear()
    loop.wakeFrame(new Float32Array(1024).fill(1), false)
    expect(stopAudio).toHaveBeenCalledOnce()
    expect(loop.answerActive()).toBe(false)
    expect(await question).toBe(false)
    expect(capture).not.toHaveBeenCalled()
  })
})
