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
  const port = await until(() => {
    try { return existsSync(portFile) && readFileSync(portFile, 'utf8').trim().split(/\r?\n/)[0] } catch { return '' }
  }, 'browser startup')
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  socket = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  const failedResponses = []
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.id) {
      const call = calls.get(message.id)
      if (message.error) call.reject(new Error(message.error.message))
      else call.resolve(message.result)
      calls.delete(message.id)
    } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text)
    else if (message.method === 'Network.requestWillBeSent') requests.push(message.params.request.url)
    else if (message.method === 'Network.responseReceived' && message.params.response.status >= 400 && !message.params.response.url.includes('frame-0075.webp')) {
      failedResponses.push(message.params.response.status + ' ' + message.params.response.url)
    }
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
    { progress: 0.06, scene: 0 },
    { progress: 0.13, scene: 1 },
    { progress: 0.22, scene: 2 },
    { progress: 0.31, scene: 3 },
    { progress: 0.40, scene: 4 },
    { progress: 0.50, scene: 5 },
    { progress: 0.59, scene: 6 },
    { progress: 0.68, scene: 7 },
    { progress: 0.78, scene: 8 },
    { progress: 0.68, scene: 7 },
    { progress: 0.50, scene: 5 },
    { progress: 0.31, scene: 3 },
    { progress: 0.13, scene: 1 },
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
    // Active scroll measurement for source-frame delivery.
    await scroll(0.05); await sleep(500); await settle('pre-active-scroll')
    for (let s = 1; s <= 6; s++) { await scroll(0.05 + s * 0.012); await sleep(160) }
    const activeStats = await read()
    console.log((cold ? 'Cold' : 'Warm') + ' active-scroll stats:', {
      clock: activeStats['Animation clock'],
      interval: activeStats['Clock interval · avg / p95'],
      changesPerSec: activeStats['Source changes · last 1 s'],
      targetVsShown: activeStats['Source frame · target / shown'],
      timeTargetVsShown: activeStats['Time · target / shown'],
    })
    for (const progress of [.78,.05,.59,.22,.72,.11]) {
      await scroll(progress); await sleep(45)
      assert.ok(await evaluate('window.visibleFrame()'), 'blank on rapid reversal')
    }
    await scroll(.68); await sleep(750); await settle('rapid recovery')
    assert.equal((await read())['Displayed scene'],'8')
    console.log(cold ? 'Cold 9-scene 60f journey passed' : 'Warm 9-scene 60f journey passed')
  }

  // Verify narrative beat in Scene 02 (Chapter I -> II).
  await scroll(0.125); await sleep(750)
  await waitFor('document.body.innerText.includes("Beyond the reach of maps, a forgotten world awaits.")', 'narrative beat 1')

  // Verify all six chapter nav buttons and Chapter VI creator sequence.
  const navCount = await evaluate('document.querySelectorAll(".chapter-nav button").length')
  assert.equal(navCount, 6, 'six chapter nav buttons')
  for (let i = 0; i < 6; i++) {
    await evaluate(`document.querySelectorAll(".chapter-nav button")[${i}].click()`)
    await until(async () => (await evaluate('document.querySelector(".chapter-nav span")?.textContent')) === 'Chapter ' + ['I','II','III','IV','V','VI'][i], 'nav chapter ' + (i + 1))
    await sleep(750)
    assert.ok(await evaluate('window.visibleFrame() || parseFloat(getComputedStyle(document.querySelector(".creator-veil")).opacity) > 0.8'), 'visible state after chapter nav ' + (i + 1))
    if (process.env.CINEMA_SCREENSHOT_DIR) {
      await evaluate('document.querySelector(".lab header button")?.click()')
      await waitFor('!document.querySelector(".lab")', 'close lab for shot')
      const shot = await send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(path.join(process.env.CINEMA_SCREENSHOT_DIR, `chapter-${i + 1}.png`), Buffer.from(shot.data, 'base64'))
      await evaluate('window.dispatchEvent(new KeyboardEvent("keydown",{key:"p"}))')
      await waitFor('!!document.querySelector(".lab select")', 'reopen lab')
    }
  }
  await scroll(0.877); await sleep(750)
  await waitFor('document.body.innerText.includes("Every world begins with imagination.")', 'creator line 1')
  await scroll(0.898); await sleep(750)
  await waitFor('document.body.innerText.includes("What you witnessed was once only a thought.")', 'creator line 2')
  await scroll(0.919); await sleep(750)
  await waitFor('document.body.innerText.includes("And every world has a creator.")', 'creator line 3')
  await scroll(0.940); await sleep(750)
  await waitFor('parseFloat(getComputedStyle(document.querySelector(".creator-signature")).opacity) > 0.9 && document.body.innerText.includes("MAH") && document.body.innerText.toLowerCase().includes("mohseen ali hawaldar") && !document.body.innerText.toUpperCase().includes("ARCLUNOR")', 'creator signature MAH visible')
  if (process.env.CINEMA_SCREENSHOT_DIR) {
    await evaluate('document.querySelector(".lab header button")?.click()')
    await waitFor('!document.querySelector(".lab")', 'close lab for creator shot')
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(path.join(process.env.CINEMA_SCREENSHOT_DIR, 'chapter-6-mah.png'), Buffer.from(shot.data, 'base64'))
    await evaluate('window.dispatchEvent(new KeyboardEvent("keydown",{key:"p"}))')
    await waitFor('!!document.querySelector(".lab select")', 'reopen lab')
  }
  await scroll(1); await sleep(850)
  await waitFor('parseFloat(getComputedStyle(document.querySelector(".creator-showcase")).opacity) > 0.9 && document.body.innerText.includes("Immersive Websites") && document.body.innerText.includes("Your idea. Our next world.") && document.body.innerText.toUpperCase().includes("CONNECT ON LINKEDIN")', 'creator showcase visible')
  if (process.env.CINEMA_SCREENSHOT_DIR) {
    await evaluate('document.querySelector(".lab header button")?.click()')
    await waitFor('!document.querySelector(".lab")', 'close lab for showcase shot')
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(path.join(process.env.CINEMA_SCREENSHOT_DIR, 'chapter-6-showcase.png'), Buffer.from(shot.data, 'base64'))
    await evaluate('window.dispatchEvent(new KeyboardEvent("keydown",{key:"p"}))')
    await waitFor('!!document.querySelector(".lab select")', 'reopen lab')
  }
  await evaluate('document.querySelector(".restart-link").click()')
  await until(async () => (await evaluate('scrollY')) < 10, 'restart returns to top')

  // Test failed-frame recovery on an uncached 150-frame switch at scene 6 (0.50).
  await scroll(0.50); await sleep(400)
  await evaluate('window.failFrame = "/chapter4/sequences/01-desert-journey/150/frame-0075.webp"')
  await choose('150')
  await until(() => evaluate('window.failedOnce === true'), 'injected frame failure')
  await sleep(1700); await settle('failed-frame recovery')
  assert.ok(await evaluate('window.visibleFrame()'), 'visible frame after recovery')
  await choose('60'); await sleep(400)

  await scroll(.04); await sleep(650)
  for (const mode of ['20','60','150','video']) {
    const before=await evaluate('scrollY')
    await choose(mode); await sleep(700); await settle('mode handoff')
    assert.equal(await evaluate('scrollY'), before)
    assert.ok(await evaluate('window.visibleFrame()'))
  }
  await scroll(.68); await sleep(900); await settle('native scene handoff')
  await choose('60'); await sleep(400)
  await waitFor('!document.querySelector("video").hasAttribute("src")', 'video released')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 810, deviceScaleFactor: 2, mobile: false })
  await scroll(.5)
  await sleep(750)
  assert.ok(await evaluate('window.visibleFrame() && document.querySelector("canvas").width >= Math.round(document.querySelector(".stage").clientWidth * 1.2) && document.querySelector("canvas").width <= Math.round(document.querySelector(".stage").clientWidth * 1.5) && document.documentElement.scrollWidth <= innerWidth'), 'responsive cover')
  await slider(0, 0)
  await slider(1, 18)
  await waitFor('Math.abs(scrollY / (document.documentElement.scrollHeight-innerHeight) - .5) < .02 && document.documentElement.scrollHeight > 18 * innerHeight', 'scroll distance preserves normalized position')
  await slider(2, .75)
  await waitFor('document.querySelector("canvas").width === Math.round(document.documentElement.clientWidth * .75)', 'live DPR control')
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await waitFor('window.liveBitmaps === 0 && document.querySelector("canvas").style.opacity === "0" && document.querySelector(".poster").naturalWidth > 0', 'reduced-motion poster and cache cleanup')
  await evaluate('document.querySelector(".lab .check input").click()')
  await waitFor('window.liveBitmaps > 0 && window.visibleFrame()', 'explicit motion preview')
  await send('Emulation.setEmulatedMedia', normalMotion)
  await waitFor('window.visibleFrame()', 'resume after reduced motion')

  // Comprehensive production preview verification (including public SettingsPopover & quality switching).
  await send('Emulation.clearDeviceMetricsOverride')
  await send('Page.navigate', { url: prod + '/?lab' })
  await waitFor('!!document.querySelector(".stage") && window.visibleFrame() && location.port === ' + JSON.stringify(new URL(prod).port), 'production experience')
  await sleep(600)
  const prodInitial = await evaluate(`(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const res = performance.getEntriesByType('resource');
    const totalEncoded = (nav?.encodedBodySize ?? 0) + res.reduce((s, r) => s + (r.encodedBodySize || 0), 0);
    const frameCount = res.filter(r => r.name.includes('/sequences/')).length;
    return { totalEncoded, resources: res.length, frameCount };
  })()`)
  console.log('Production initial load:', prodInitial)
  await evaluate('window.dispatchEvent(new KeyboardEvent("keydown",{key:"p"}))')
  await sleep(300)
  assert.equal(await evaluate('!!document.querySelector(".lab")'), false)

  // Public visitor settings: verify no technical jargon, test Cinematic -> Performance -> Auto persistence & non-reset scroll.
  await scroll(0.14); await sleep(650)
  const beforeQualitySwitchY = await evaluate('scrollY')
  await evaluate('document.querySelector(\'[aria-controls="visitor-settings"]\').click()')
  await waitFor('!!document.querySelector("#visitor-settings")', 'visitor settings open')
  const settingsText = await evaluate('document.querySelector("#visitor-settings").innerText')
  assert.ok(!settingsText.includes('RGBA') && !settingsText.includes('fps') && !settingsText.includes('ms'), 'no developer diagnostics in public settings')
  await evaluate('document.querySelectorAll("#visitor-settings [role=radio]")[2].click()')
  await waitFor('localStorage.getItem("aethoria.quality") === "cinematic"', 'cinematic persisted')
  await sleep(750)
  assert.equal(await evaluate('scrollY'), beforeQualitySwitchY, 'quality switch preserves scroll position')
  assert.ok(await evaluate('window.visibleFrame()'), 'visible frame after cinematic switch')
  assert.ok(requests.some(url => url.startsWith(prod) && url.includes('/150/')), 'production fetches 150f frames when Cinematic selected')

  await evaluate('document.querySelectorAll("#visitor-settings [role=radio]")[1].click()')
  await waitFor('localStorage.getItem("aethoria.quality") === "performance"', 'performance persisted')
  await sleep(600)
  await evaluate('document.querySelector(".settings-reset").click()')
  await waitFor('localStorage.getItem("aethoria.quality") === "auto"', 'reset to auto')
  await evaluate('document.querySelector("#visitor-settings header button").click()')
  await waitFor('!document.querySelector("#visitor-settings")', 'close visitor settings')

  for (let i = 0; i < 6; i++) {
    await evaluate(`document.querySelectorAll(".chapter-nav button")[${i}].click()`)
    await until(async () => (await evaluate('document.querySelector(".chapter-nav span")?.textContent')) === 'Chapter ' + ['I','II','III','IV','V','VI'][i], 'prod nav chapter ' + (i + 1))
    await sleep(600)
  }
  await scroll(1); await sleep(800)
  await waitFor('document.body.innerText.includes("MAH") && document.body.innerText.toLowerCase().includes("mohseen ali hawaldar") && document.body.innerText.includes("Your idea. Our next world.") && !document.body.innerText.toUpperCase().includes("ARCLUNOR")', 'prod creator reveal and showcase')
  await evaluate('document.querySelector(".restart-link").click()')
  await waitFor('scrollY < 10 && window.visibleFrame()', 'prod restart returns to top')

  // Mobile & tablet matrix verification on production preview.
  const mobileMatrix = [
    { name: 'mobile-360', width: 360, height: 800, dpr: 3, mobile: true },
    { name: 'mobile-390', width: 390, height: 844, dpr: 3, mobile: true },
    { name: 'mobile-430', width: 430, height: 932, dpr: 3, mobile: true },
    { name: 'tablet-portrait', width: 768, height: 1024, dpr: 2, mobile: true },
    { name: 'tablet-landscape', width: 1024, height: 768, dpr: 2, mobile: true },
  ]
  for (const vp of mobileMatrix) {
    await send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: vp.dpr, mobile: vp.mobile })
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    await send('Page.reload')
    await waitFor('!!document.querySelector(".stage") && window.visibleFrame()', vp.name + ' ready')
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'), vp.name + ' no horizontal overflow')
    assert.ok(await evaluate('window.liveBitmaps <= ' + (vp.width < 1024 ? 10 : 16)), vp.name + ' bitmap cache bounded')
    if (vp.name === 'mobile-360') {
      await evaluate('document.querySelector(\'[aria-controls="visitor-settings"]\').click()')
      await waitFor('!!document.querySelector("#visitor-settings")', 'mobile settings open')
      const fits = await evaluate('(() => { const r = document.querySelector("#visitor-settings").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()')
      assert.ok(fits, 'mobile-360 settings popover fits inside viewport')
      await evaluate('document.querySelector("#visitor-settings header button").click()')
      await waitFor('!document.querySelector("#visitor-settings")', 'mobile settings close')
      if (process.env.CINEMA_SCREENSHOT_DIR) {
        const s0 = await send('Page.captureScreenshot', { format: 'png' })
        writeFileSync(path.join(process.env.CINEMA_SCREENSHOT_DIR, 'mobile-360-opening.png'), Buffer.from(s0.data, 'base64'))
        await scroll(0.32); await sleep(700)
        const s3 = await send('Page.captureScreenshot', { format: 'png' })
        writeFileSync(path.join(process.env.CINEMA_SCREENSHOT_DIR, 'mobile-360-ch3.png'), Buffer.from(s3.data, 'base64'))
        await scroll(1); await sleep(800)
        const s6 = await send('Page.captureScreenshot', { format: 'png' })
        writeFileSync(path.join(process.env.CINEMA_SCREENSHOT_DIR, 'mobile-360-showcase.png'), Buffer.from(s6.data, 'base64'))
      }
    }
    if (vp.name === 'mobile-390') {
      const cta = await evaluate(`(() => {
        const a = document.querySelector('a.cta-primary')
        return a ? { href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel'), text: a.textContent?.trim(), pending: Boolean(document.querySelector('.cta-pending')) } : null
      })()`)
      assert.deepEqual(cta, {
        href: 'https://in.linkedin.com/in/mohseenalihawaldar',
        target: '_blank',
        rel: 'noopener noreferrer',
        text: 'Connect on LinkedIn',
        pending: false,
      }, 'LinkedIn creator CTA verified')
      await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 3, mobile: true })
      await sleep(300)
      await scroll(0.25); await sleep(400)
      await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 860, deviceScaleFactor: 3, mobile: true })
      await sleep(400)
      const expanded = await evaluate(`(() => ({
        viewport: Math.round(document.querySelector('.stage-viewport').getBoundingClientRect().bottom),
        canvas: Math.round(document.querySelector('.cinematic-canvas').getBoundingClientRect().bottom),
        footer: Math.round(document.querySelector('.stage-footer').getBoundingClientRect().bottom),
        overflow: document.documentElement.scrollWidth - innerWidth,
      }))()`)
      assert.equal(expanded.viewport, 860, 'mobile viewport expands to 100dvh on toolbar collapse')
      assert.equal(expanded.canvas, 860, 'cinematic canvas fills expanded mobile viewport')
      assert.ok(expanded.footer > 800, 'stage footer stays anchored near bottom of expanded viewport')
      assert.equal(expanded.overflow, 0, 'no horizontal overflow after toolbar collapse')
      await scroll(0.5); await sleep(650)
      await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 3, mobile: true })
      await sleep(500)
      assert.ok(await evaluate('window.visibleFrame() && document.documentElement.scrollWidth <= innerWidth'), 'orientation change landscape ok')
    }
  }

  // Throttled mobile simulation (4x CPU + Fast 3G) on production preview.
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true })
  await send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await send('Network.emulateNetworkConditions', { offline: false, latency: 120, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 })
  await send('Network.setCacheDisabled', { cacheDisabled: true })
  await send('Page.reload')
  await waitFor('!!document.querySelector(".stage") && window.visibleFrame()', 'throttled mobile ready')
  await sleep(700)
  const mobileInitial = await evaluate(`(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const res = performance.getEntriesByType('resource');
    return { totalEncoded: (nav?.encodedBodySize ?? 0) + res.reduce((s, r) => s + (r.encodedBodySize || 0), 0), resources: res.length, liveBitmaps: window.liveBitmaps };
  })()`)
  console.log('Throttled mobile initial load:', mobileInitial)
  await scroll(0.14); await sleep(900)
  assert.ok(await evaluate('window.visibleFrame()'), 'throttled mobile visible after scroll')
  await send('Emulation.setCPUThrottlingRate', { rate: 1 })
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  await send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await send('Emulation.clearDeviceMetricsOverride')

  assert.ok(requests.some(url => url.includes('/02-final-horizon/60/')), 'final horizon 60f sequence fetched')
  assert.deepEqual(failedResponses, [], 'no unexpected HTTP >= 400 responses')
  assert.deepEqual(errors, [])
  console.log('Desktop, mobile, tablet, throttled mobile, and production verification: passed.')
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
