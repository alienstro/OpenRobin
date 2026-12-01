// The native messaging host of OpenRobin. The browser starts it. It copies messages between the
// browser (standard input and output, 4-byte length + JSON) and the app (a Unix socket, one JSON
// message on each line). It has no logic and no network: the socket is a file of the user.
// The app writes this file to its data folder and starts it with ELECTRON_RUN_AS_NODE.
import fs from 'node:fs'
import { clearTimeout, setTimeout } from 'node:timers'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const SOCKET = process.env.OPENROBIN_BROWSER_SOCKET
const MAX = 1_000_000
const LE = os.endianness() === 'LE'
if (!SOCKET) process.exit(2)

let sock = null
let hello = null
let inbuf = Buffer.alloc(0)
let wait = 1000
/** The timer of the next reconnect. One only, so a hello in the wait cannot open a second socket. */
let retry = null

function toBrowser(obj) {
  const body = Buffer.from(JSON.stringify(obj))
  if (body.length > MAX) return
  const head = Buffer.alloc(4)
  if (LE) head.writeUInt32LE(body.length)
  else head.writeUInt32BE(body.length)
  process.stdout.write(Buffer.concat([head, body]))
}

// Messages that come before the connection is ready wait here, in order, after the hello.
let ready = false
const queue = []

function toApp(obj) {
  if (ready && sock && !sock.destroyed && sock.writable) sock.write(JSON.stringify(obj) + '\n')
  else if (queue.push(obj) > 50) queue.shift()
}

/** The socket and its folder must belong to this user. Another user could bind the path first. */
function socketIsMine() {
  try {
    const uid = process.getuid?.()
    const st = fs.lstatSync(SOCKET)
    const dir = fs.lstatSync(path.dirname(SOCKET))
    return st.isSocket() && (uid === undefined || (st.uid === uid && dir.uid === uid))
  } catch {
    return false
  }
}

function scheduleRetry() {
  clearTimeout(retry)
  retry = setTimeout(connect, wait)
  wait = Math.min(wait * 2, 15000)
}

function connect() {
  clearTimeout(retry)
  retry = null
  if (!hello || sock) return
  if (!socketIsMine()) return scheduleRetry()
  let buf = ''
  const s = net.createConnection(SOCKET)
  sock = s
  s.on('connect', () => {
    wait = 1000
    s.write(JSON.stringify(hello) + '\n')
    ready = true
    for (const m of queue.splice(0)) toApp(m)
  })
  s.on('data', (d) => {
    buf += d.toString('utf8')
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i)
      buf = buf.slice(i + 1)
      try {
        const msg = JSON.parse(line)
        // A refusal ends the try. The browser must send a new hello (for example a new code).
        if (msg && msg.t === 'denied') hello = null
        toBrowser(msg)
      } catch {
        /* a bad line is dropped */
      }
    }
    if (buf.length > MAX) s.destroy()
  })
  s.on('error', () => undefined)
  s.on('close', () => {
    if (sock === s) {
      sock = null
      ready = false
      // A command or an answer from before the break is old.
      queue.length = 0
    }
    // The app is not running or it closed: try again later. The browser port stays open.
    if (hello) scheduleRetry()
  })
}

process.stdin.on('data', (d) => {
  inbuf = Buffer.concat([inbuf, d])
  while (inbuf.length >= 4) {
    const n = LE ? inbuf.readUInt32LE(0) : inbuf.readUInt32BE(0)
    if (n > MAX) process.exit(3)
    if (inbuf.length < 4 + n) return
    const text = inbuf.subarray(4, 4 + n).toString('utf8')
    inbuf = inbuf.subarray(4 + n)
    let msg
    try {
      msg = JSON.parse(text)
    } catch {
      continue
    }
    if (msg && msg.t === 'hello') {
      hello = msg
      if (sock) sock.destroy()
      else connect()
    } else toApp(msg)
  }
})
process.stdin.on('end', () => process.exit(0))
