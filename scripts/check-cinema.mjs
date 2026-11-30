import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const dev = process.env.CINEMA_DEV_URL ?? 'http://127.0.0.1:5173'
const prod = process.env.CINEMA_PROD_URL ?? 'http://127.0.0.1:4173'
const binary = process.env.CHROME_PATH ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync)
if (!binary) throw new Error('Set CHROME_PATH to an installed Chromium browser.')
const profile = mkdtempSync(path.join(tmpdir(), 'aethoria-browser-'))
const browser = spawn(binary, ['--headless=new', '--remote-debugging-address=127.0.0.1',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--window-size=1440,900', 'about:blank'],
{ windowsHide: true, stdio: 'ignore' })
const exited = new Promise(resolve => browser.once('exit', resolve))
let socket, serial = 0
const calls = new Map(), errors = [], requests = []
async function until(fn, label, limit = 10000) {
  const start = Date.now()
  while (Date.now() - start < limit) {
    const result = await fn()
    if (result) return result
    await sleep(70)
  }
  throw new Error('Timed out: ' + label)
}
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++serial
    calls.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}
async function evaluate(expression) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
  return result.value
}
const waitFor = (expression, label) => until(() => evaluate(expression), label)
const read = () => evaluate('Object.fromEntries([...document.querySelectorAll(".lab dl div")].map(r => [r.firstChild.textContent,r.lastChild.textContent]))')
const scroll = p => evaluate('window.scrollTo(0,(document.documentElement.scrollHeight-innerHeight)*' + p + ')')
const choose = mode => evaluate('void (s => { s.value = ' + JSON.stringify(mode) + '; s.dispatchEvent(new Event("change",{bubbles:true})) })(document.querySelector(".lab select"))')
const slider = (index, value) => evaluate(`(() => {
  const input = document.querySelectorAll('.lab input[type=range]')[${index}];
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${value});
  input.dispatchEvent(new Event('input', {bubbles:true}));
})()`)
async function settle(label) {
  await until(async () => {
    const r = await read()
    const [a, b] = (r['Source frame · target / shown'] ?? '').split(' / ')
    return a && a !== '—' && a === b
  }, label)
}

try {
  const portFile = path.join(profile, 'DevToolsActivePort')
  const port = await until(() => existsSync(portFile) && readFileSync(portFile, 'utf8').split(/\r?\n/)[0], 'browser startup')
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  socket = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.id) {
      const call = calls.get(message.id)
      if (message.error) call.reject(new Error(message.error.message))
      else call.resolve(message.result)
      calls.delete(message.id)
    } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text)
    else if (message.method === 'Network.requestWillBeSent') requests.push(message.params.request.url)
  }
  await send('Page.enable')
  await send('Network.enable')
  await send('Runtime.enable')
  const normalMotion = { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] }
  await send('Emulation.setEmulatedMedia', normalMotion)
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.liveBitmaps = 0;
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, options) => {
      if (window.failFrame && String(input).endsWith(window.failFrame)) {
        window.failFrame = null; window.failedOnce = true;
        return Promise.resolve(new Response('', {status:503}));
      }
      return nativeFetch(input, options);
    };
    const decode = window.createImageBitmap.bind(window);
    window.createImageBitmap = async (...args) => { const b = await decode(...args); window.liveBitmaps++; return b };
    const release = ImageBitmap.prototype.close;
    ImageBitmap.prototype.close = function() { window.liveBitmaps--; return release.call(this) };
    window.visibleFrame = () => {
      const c = document.querySelector('.cinematic-canvas'), v = document.querySelector('video');
      let image = c;
      if (+getComputedStyle(v).opacity) image = v;
      else if (!+getComputedStyle(c).opacity) return false;
      const sample = document.createElement('canvas'); sample.width = sample.height = 3;
      const ctx = sample.getContext('2d'); ctx.drawImage(image,0,0,3,3);
      return ctx.getImageData(0,0,3,3).data.some((x,i) => i % 4 !== 3 && x > 8)
    };
  ` })
  await send('Page.navigate', { url: dev + '/?lab' })
  await waitFor('!!document.querySelector(".lab select") && window.visibleFrame()', 'opening with lab')
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 150, y: 260, deltaX: 0, deltaY: 380 })
  await waitFor('scrollY > 0', 'native wheel input')
  await scroll(0)
  await waitFor('document.querySelector(".journey output").value === "00%"', 'opening position')
  if (process.env.CINEMA_SCREENSHOT) {
    await evaluate('document.querySelector(".lab header button").click()')
    await waitFor('!document.querySelector(".lab")', 'close panel')
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(process.env.CINEMA_SCREENSHOT, Buffer.from(shot.data, 'base64'))
    await evaluate('window.dispatchEvent(new KeyboardEvent("keydown",{key:"p"}))')
    await waitFor('!!document.querySelector(".lab select")', 'P opens panel')
  }

  const journeyStops = [
    { progress: 0, scene: 0 },
    { progress: 0.08, scene: 0 },
    { progress: 0.16, scene: 1 },
    { progress: 0.27, scene: 2 },
    { progress: 0.37, scene: 3 },
    { progress: 0.48, scene: 4 },
    { progress: 0.59, scene: 5 },
    { progress: 0.70, scene: 6 },
    { progress: 0.81, scene: 7 },
    { progress: 0.96, scene: 8 },
    { progress: 0.81, scene: 7 },
    { progress: 0.59, scene: 5 },
    { progress: 0.37, scene: 3 },
    { progress: 0.16, scene: 1 },
    { progress: 0, scene: 0 },
  ]

  for (const cold of [true, false]) {
    await send('Network.setCacheDisabled', {cacheDisabled:cold})
    await send('Page.reload')
    await waitFor('!!document.querySelector(".lab select") && window.visibleFrame()', 'journey ready')
    for (const stop of journeyStops) {
      await scroll(stop.progress)
      await sleep(750)
      await until(async () => (await read())['Displayed scene'] === String(stop.scene + 1), 'scene ' + stop.scene)
      assert.ok(await evaluate('window.visibleFrame()'), 'blank in journey at scene ' + stop.scene)
      assert.ok(await evaluate('window.liveBitmaps <= 18'), 'decoded cache bound')
    }
    for (const progress of [.95,.05,.72,.28,.85,.12]) {
      await scroll(progress); await sleep(45)
      assert.ok(await evaluate('window.visibleFrame()'), 'blank on rapid reversal')
    }
    await scroll(.81); await sleep(750); await settle('rapid recovery')
    assert.equal((await read())['Displayed scene'],'8')
    console.log(cold ? 'Cold 9-scene journey passed' : 'Warm 9-scene journey passed')
  }

  // Test chapter navigation across all five chapters and restart from final horizon.
  const navCount = await evaluate('document.querySelectorAll(".chapter-nav button").length')
  assert.equal(navCount, 5, 'five chapter nav buttons')
  for (let i = 0; i < 5; i++) {
    await evaluate(`document.querySelectorAll(".chapter-nav button")[${i}].click()`)
    await until(async () => (await evaluate('document.querySelector(".chapter-nav span")?.textContent')) === 'Chapter ' + ['I','II','III','IV','V'][i], 'nav chapter ' + (i + 1))
    await sleep(750)
    assert.ok(await evaluate('window.visibleFrame()'), 'visible frame after chapter nav ' + (i + 1))
    if (process.env.CINEMA_SCREENSHOT_DIR) {
      await evaluate('document.querySelector(".lab header button")?.click()')
      await waitFor('!document.querySelector(".lab")', 'close lab for shot')
      const shot = await send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(path.join(process.env.CINEMA_SCREENSHOT_DIR, `chapter-${i + 1}.png`), Buffer.from(shot.data, 'base64'))
      await evaluate('window.dispatchEvent(new KeyboardEvent("keydown",{key:"p"}))')
      await waitFor('!!document.querySelector(".lab select")', 'reopen lab')
    }
  }
  await scroll(1); await sleep(850); await settle('final horizon')
  assert.equal((await read())['Displayed scene'], '9')
  await waitFor('parseFloat(getComputedStyle(document.querySelector(".horizon-finale")).opacity) > 0.9', 'horizon finale visible')
  if (process.env.CINEMA_SCREENSHOT_DIR) {
    await evaluate('document.querySelector(".lab header button")?.click()')
    await waitFor('!document.querySelector(".lab")', 'close lab for finale shot')
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(path.join(process.env.CINEMA_SCREENSHOT_DIR, 'final-horizon.png'), Buffer.from(shot.data, 'base64'))
    await evaluate('window.dispatchEvent(new KeyboardEvent("keydown",{key:"p"}))')
    await waitFor('!!document.querySelector(".lab select")', 'reopen lab')
  }
  await evaluate('document.querySelector(".restart-link").click()')
  await until(async () => (await evaluate('scrollY')) < 10, 'restart returns to top')

  // Test failed-frame recovery on a fresh scene jump.
  await evaluate('window.failFrame = "/chapter4/sequences/01-desert-journey/150/frame-0075.webp"')
  await scroll(0.59); await sleep(400)
  await until(() => evaluate('window.failedOnce === true'), 'injected frame failure')
  await sleep(1700); await settle('failed-frame recovery')
  assert.ok(await evaluate('window.visibleFrame()'), 'visible frame after recovery')

  await scroll(.04); await sleep(650)
  for (const mode of ['20','60','150','video']) {
    const before=await evaluate('scrollY')
    await choose(mode); await sleep(700); await settle('mode handoff')
    assert.equal(await evaluate('scrollY'), before)
    assert.ok(await evaluate('window.visibleFrame()'))
  }
  await scroll(.81); await sleep(900); await settle('native scene handoff')
  await choose('150'); await sleep(400)
  await waitFor('!document.querySelector("video").hasAttribute("src")', 'video released')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 810, deviceScaleFactor: 2, mobile: false })
  await scroll(.5)
  await sleep(750)
  assert.ok(await evaluate('window.visibleFrame() && document.querySelector("canvas").width === Math.round(document.querySelector(".stage").clientWidth * 1.5) && document.documentElement.scrollWidth <= innerWidth'), 'responsive cover')
  await slider(0, 0)
  await slider(1, 18)
  await waitFor('Math.abs(scrollY / (document.documentElement.scrollHeight-innerHeight) - .5) < .02 && document.documentElement.scrollHeight > 18 * innerHeight', 'scroll distance preserves normalized position')
  await slider(2, .75)
  await waitFor('document.querySelector("canvas").width === Math.round(document.querySelector(".stage").clientWidth * .75)', 'live DPR control')
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await waitFor('window.liveBitmaps === 0 && document.querySelector("canvas").style.opacity === "0" && document.querySelector(".poster").naturalWidth > 0', 'reduced-motion poster and cache cleanup')
  await evaluate('document.querySelector(".lab .check input").click()')
  await waitFor('window.liveBitmaps > 0 && window.visibleFrame()', 'explicit motion preview')
  await send('Emulation.setEmulatedMedia', normalMotion)
  await waitFor('window.visibleFrame()', 'resume after reduced motion')
  await send('Page.navigate', { url: prod + '/?lab' })
  await waitFor('!!document.querySelector(".stage") && window.visibleFrame() && location.port === ' + JSON.stringify(new URL(prod).port), 'production experience')
  await evaluate('window.dispatchEvent(new KeyboardEvent("keydown",{key:"p"}))')
  await sleep(300)
  assert.equal(await evaluate('!!document.querySelector(".lab")'), false)
  assert.ok(requests.some(url => url.includes('/02-final-horizon/150/')), 'final horizon sequence fetched')
  assert.deepEqual(errors, [])
  console.log('Chapter nav, finale, recovery, resize, reduced motion, cleanup, production lab exclusion: passed.')
} catch (error) {
  if (socket?.readyState === WebSocket.OPEN) console.error(await evaluate('({url:location.href,text:document.body.innerText.slice(0,2200),canvas:document.querySelector("canvas")?.style.opacity})'), errors, requests.slice(-10))
  throw error
} finally {
  if (socket?.readyState === WebSocket.OPEN) { await send('Browser.close').catch(() => {}); socket.close() }
  browser.kill()
  await Promise.race([exited, sleep(2000)])
  if (path.dirname(profile) === tmpdir() && path.basename(profile).startsWith('aethoria-browser-')) {
    rmSync(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 })
  }
}
