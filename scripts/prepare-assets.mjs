// Run with npm run assets:prepare. Originals live in assets-source (or public/assets/chapter*).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  constants, cpSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
process.chdir(root)
const archive = 'assets-source'
const publicAssets = 'public/assets'
const manifestPath = publicAssets + '/asset-manifest.json'
const preparedRoot = publicAssets + '/prepared'
const previousManifest = existsSync(manifestPath)
  ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null
const maxWidth = 1280
const frameQuality = 80
const compressionLevel = 5
const stillQuality = 85
const defaultSceneConfig = {
  frameCounts: [60],
  maxWidth,
  quality: frameQuality,
  compressionLevel,
}
// Per-scene overrides keyed by public video URL (e.g. '/assets/chapter1/videos/01-reveal.mp4').
// Keep 150-frame (and 20-frame) comparison variants configurable for dev; vite build prunes dist to production defaults.
const sceneConfigs = {
  '/assets/chapter1/videos/01-reveal.mp4': { frameCounts: [20, 60, 150] },
  '/assets/chapter1/videos/02-approach.mp4': { frameCounts: [60, 150] },
  '/assets/chapter2/videos/03-interior.mp4': { frameCounts: [60, 150] },
  '/assets/chapter3/videos/01-palace-approach.mp4': { frameCounts: [60, 150] },
  '/assets/chapter3/videos/02-throne-approach.mp4': { frameCounts: [60, 150] },
  '/assets/chapter4/videos/01-desert-journey.mp4': { frameCounts: [60, 150] },
  '/assets/chapter4/videos/02-desert-relic-approach.mp4': { frameCounts: [60, 150] },
  '/assets/chapter5/videos/01-water-journey.mp4': { frameCounts: [60, 150] },
  '/assets/chapter5/videos/02-final-horizon.mp4': { frameCounts: [60, 150] },
}
const externalConfigPath = process.env.ASSET_SCENE_CONFIG
  ? path.resolve(root, process.env.ASSET_SCENE_CONFIG)
  : (existsSync('scripts/asset-scenes.json') ? 'scripts/asset-scenes.json' : null)
const externalConfigs = externalConfigPath ? JSON.parse(readFileSync(externalConfigPath, 'utf8')) : {}

function resolveSceneVariants(videoUrl) {
  const merged = { ...defaultSceneConfig, ...sceneConfigs[videoUrl], ...externalConfigs[videoUrl] }
  const frameCounts = Array.isArray(merged.frameCounts) ? merged.frameCounts : [merged.frameCount ?? 150]
  const baseWidth = Number(merged.maxWidth ?? maxWidth)
  const baseQuality = Number(merged.quality ?? frameQuality)
  const baseCompression = Number(merged.compressionLevel ?? compressionLevel)
  const variants = [...new Set(frameCounts.map(Number))]
    .sort((a, b) => a - b)
    .map(targetCount => ({ targetCount, maxWidth: baseWidth, quality: baseQuality, compressionLevel: baseCompression }))
  // Include a 960px mobile Performance derivative for 60-frame sequences.
  if (variants.some(v => v.targetCount === 60) && baseWidth > 960) {
    variants.unshift({ targetCount: 60, maxWidth: 960, quality: 76, compressionLevel: baseCompression })
  }
  return variants
}

function run(tool, args) {
  return execFileSync(tool, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
}

function probe(file, entries, options = []) {
  return JSON.parse(run('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', ...options,
    '-show_entries', entries, '-of', 'json', file,
  ]))
}

function verifyDecodedImage(file, expectedWidth, expectedHeight) {
  run('ffmpeg', ['-nostdin', '-v', 'error', '-xerror', '-i', file, '-f', 'null', '-'])
  const [stream] = probe(file, 'stream=width,height').streams
  if (stream.width !== expectedWidth || stream.height !== expectedHeight) {
    throw new Error(`Decoded dimensions mismatch for ${file}: expected ${expectedWidth}x${expectedHeight}, got ${stream.width}x${stream.height}`)
  }
}

function verifyDecodedSequence(pattern, expectedCount, expectedWidth, expectedHeight) {
  run('ffmpeg', ['-nostdin', '-v', 'error', '-xerror', '-f', 'image2', '-start_number', '1', '-i', pattern, '-f', 'null', '-'])
  const [stream] = probe(pattern, 'stream=width,height,nb_read_frames', ['-count_frames', '-f', 'image2', '-start_number', '1']).streams
  if (Number(stream.nb_read_frames) !== expectedCount) {
    throw new Error(`Decoded sequence frame count mismatch for ${pattern}: expected ${expectedCount}, got ${stream.nb_read_frames}`)
  }
  if (stream.width !== expectedWidth || stream.height !== expectedHeight) {
    throw new Error(`Decoded sequence dimensions mismatch for ${pattern}: expected ${expectedWidth}x${expectedHeight}, got ${stream.width}x${stream.height}`)
  }
}

function filesUnder(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = dir + '/' + entry.name
    return entry.isDirectory() ? filesUnder(file) : [file]
  }).sort()
}

function discoverSources() {
  const entries = []
  const seenProjectPaths = new Set()
  for (const sourcePath of filesUnder(archive)) {
    const relative = sourcePath.slice(archive.length + 1)
    const template = relative.startsWith('template/')
    const projectPath = template ? relative.slice('template/'.length) : publicAssets + '/' + relative
    seenProjectPaths.add(projectPath)
    entries.push({ sourcePath, relative, template, projectPath })
  }
  for (const sourcePath of filesUnder(publicAssets)) {
    if (sourcePath === manifestPath || sourcePath.startsWith(preparedRoot + '/')) continue
    if (seenProjectPaths.has(sourcePath)) continue
    const relative = sourcePath.slice(publicAssets.length + 1)
    entries.push({ sourcePath, relative, template: false, projectPath: sourcePath })
  }
  return entries
}

function hashFile(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function encode(input, args, output, encoderOptions) {
  mkdirSync(path.dirname(output), { recursive: true })
  run('ffmpeg', ['-nostdin', '-v', 'error', '-n', '-i', input, '-map', '0:v:0',
    ...args, '-c:v', 'libwebp', ...encoderOptions,
    '-f', 'image2', output])
}

// Choose distinct display frames nearest evenly spaced source times, including both ends.
function sample(timeline, count) {
  count = Math.min(count, timeline.length)
  if (count < 2) throw new Error('Sequence needs at least two video frames')
  const start = timeline[0].pts
  const span = timeline.at(-1).pts - start
  const indices = []
  let next = 0
  for (let i = 0; i < count; i++) {
    const target = start + (span * i) / (count - 1)
    const limit = timeline.length - (count - i)
    while (next < limit && Math.abs(timeline[next + 1].pts - target) <= Math.abs(timeline[next].pts - target)) next++
    indices.push(next++)
  }
  return indices
}

function prepare(stage) {
  const images = [], videos = [], vectors = [], sequences = []
  const outputs = []
  function output(file) {
    const info = { path: file, sizeBytes: statSync(stage + '/' + file).size }
    outputs.push(info)
    return info
  }

  for (const { sourcePath, relative, template, projectPath } of discoverSources()) {
    const source = { sourcePath, originalPath: projectPath, sizeBytes: statSync(sourcePath).size, sha256: hashFile(sourcePath) }
    const ext = path.extname(relative).toLowerCase()
    if (ext === '.svg') {
      const tag = readFileSync(sourcePath, 'utf8').match(/<svg\b[^>]*>/)[0]
      // Symbol sprites may have no intrinsic outer dimensions.
      const dimension = name => Number(tag.match(new RegExp('\\b' + name + '="([\\d.]+)"'))?.[1]) || null
      vectors.push({ ...source, width: dimension('width'), height: dimension('height') })
      continue
    }
    const { streams: [stream], format } = probe(sourcePath, 'format=duration:stream=width,height,pix_fmt,codec_name,avg_frame_rate,r_frame_rate,nb_frames,time_base,duration')
    Object.assign(source, { width: stream.width, height: stream.height, codec: stream.codec_name })
    if (ext === '.mp4') {
      if (sourcePath !== projectPath) {
        mkdirSync(path.dirname(projectPath), { recursive: true })
        if (!existsSync(projectPath)) copyFileSync(sourcePath, projectPath, constants.COPYFILE_EXCL)
        else if (hashFile(projectPath) !== source.sha256) copyFileSync(sourcePath, projectPath)
      }
      videos.push({ ...source, url: projectPath.slice('public'.length),
        durationSeconds: Number(format.duration), videoDurationSeconds: Number(stream.duration),
        averageFrameRate: stream.avg_frame_rate, nominalFrameRate: stream.r_frame_rate,
        timeBase: stream.time_base, frameCount: Number(stream.nb_frames) })
    } else if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') {
      const existing = previousManifest?.images.find(i =>
        (i.sourcePath === source.sourcePath || i.originalPath === source.originalPath) &&
        i.sha256 === source.sha256 &&
        (i.optimized?.quality ?? previousManifest.settings?.stillQuality ?? stillQuality) === stillQuality
      )
      if (existing && existsSync(existing.optimized.path)) { images.push(existing); continue }
      const file = (template ? 'template/images/' + path.basename(relative) : relative).replace(/\.(png|jpe?g)$/i, '.webp')
      const lossless = stream.pix_fmt === 'pal8'
      const encoderOptions = lossless ? ['-lossless', '1', '-compression_level', '6']
        : ['-quality', String(stillQuality), '-compression_level', '5']
      encode(sourcePath, ['-frames:v', '1'], stage + '/' + file, encoderOptions)
      const [encoded] = probe(stage + '/' + file, 'stream=width,height').streams
      if (encoded.width !== stream.width || encoded.height !== stream.height) throw new Error('Still dimensions changed: ' + file)
      verifyDecodedImage(stage + '/' + file, stream.width, stream.height)
      images.push({ ...source, frameCount: 1, optimized: Object.assign(output(file), encoded, { lossless }) })
    } else {
      throw new Error('Unrecognized archive asset: ' + relative)
    }
  }

  for (const video of videos) {
    const variants = resolveSceneVariants(video.url)
    const prevVideo = previousManifest?.videos.find(v => v.url === video.url)
    const findExisting = variant => previousManifest?.sequences.find(s =>
      s.sourceUrl === video.url &&
      s.targetCount === variant.targetCount &&
      (s.maxWidth ?? previousManifest.settings?.frameMaxWidth ?? maxWidth) === variant.maxWidth &&
      (s.quality ?? previousManifest.settings?.frameQuality ?? frameQuality) === variant.quality &&
      (s.compressionLevel ?? compressionLevel) === variant.compressionLevel
    )
    const missingOrChanged = variants.filter(variant => {
      const existing = findExisting(variant)
      return !(existing && prevVideo?.sha256 === video.sha256 && existing.frames.every(f => existsSync(f.path)))
    })
    const timeline = missingOrChanged.length
      ? probe(video.sourcePath, 'frame=pts,pts_time', ['-show_frames']).frames
      : null
    if (timeline && (timeline.length !== video.frameCount || timeline.some((f, i) =>
      !Number.isSafeInteger(f.pts) || (i > 0 && f.pts <= timeline[i - 1].pts)))) {
      throw new Error('Invalid video timeline: ' + video.sourcePath)
    }

    for (const variant of variants) {
      const existing = findExisting(variant)
      if (existing && prevVideo?.sha256 === video.sha256 && existing.frames.every(f => existsSync(f.path))) {
        sequences.push(existing)
        continue
      }
      const indices = sample(timeline, variant.targetCount)
      const relative = video.url.slice('/assets/'.length)
      const suffix = variant.maxWidth < maxWidth ? `${variant.targetCount}-${variant.maxWidth}` : String(variant.targetCount)
      const dir = relative.replace('/videos/', '/sequences/').replace(/\.mp4$/i, '') + '/' + suffix
      // Group terms to stay within FFmpeg's expression nesting limit.
      const groups = []
      for (let start = 0; start < indices.length; start += 16) {
        const terms = indices.slice(start, start + 16).map(index => 'eq(n,' + index + ')')
        groups.push('(' + terms.join('+') + ')')
      }
      const select = groups.join('+')
      const filter = "select='" + select + "',scale=w='min(iw," + variant.maxWidth + ")':h=-2:flags=lanczos:out_range=tv"
      const pattern = stage + '/' + dir + '/frame-%04d.webp'
      encode(video.sourcePath, ['-vf', filter, '-fps_mode', 'passthrough', '-start_number', '1'],
        pattern, ['-quality', String(variant.quality), '-compression_level', String(variant.compressionLevel)])
      const files = filesUnder(stage + '/' + dir)
      if (files.length !== indices.length) throw new Error('Unexpected sequence length: ' + dir)
      const { width, height } = probe(files[0], 'stream=width,height').streams[0]
      if (width > variant.maxWidth || width > video.width) {
        throw new Error(`Sequence width ${width} exceeds allowed bounds for ${dir}`)
      }
      verifyDecodedSequence(pattern, indices.length, width, height)
      const frames = files.map((file, i) => {
        const sourceFrameIndex = indices[i]
        return Object.assign(output(file.slice(stage.length + 1)), { sourceFrameIndex,
          sourcePts: timeline[sourceFrameIndex].pts, timestampSeconds: Number(timeline[sourceFrameIndex].pts_time) })
      })
      sequences.push({ sourcePath: video.sourcePath, sourceUrl: video.url, timeBase: video.timeBase,
        targetCount: variant.targetCount, frameCount: frames.length, maxWidth: variant.maxWidth, quality: variant.quality,
        compressionLevel: variant.compressionLevel, width, height,
        sizeBytes: frames.reduce((n, f) => n + f.sizeBytes, 0), frames })
    }
  }

  if (!outputs.length) return { version: 1, settings: { stillQuality, frameQuality, frameMaxWidth: maxWidth }, images, videos, vectors, sequences }

  // Publish complete generations before switching the manifest. Existing readers retain valid URLs.
  const digest = createHash('sha256')
  for (const item of outputs) digest.update(item.path).update('\0').update(hashFile(stage + '/' + item.path))
  const directory = preparedRoot + '/' + digest.digest('hex').slice(0, 20)
  mkdirSync(path.dirname(directory), { recursive: true })
  try {
    renameSync(stage, directory)
  } catch (error) {
    if (!existsSync(directory) && error.code === "EPERM") cpSync(stage, directory, { recursive: true, errorOnExist: true, force: false })
    if (!existsSync(directory)) throw error
    for (const item of outputs) {
      if (hashFile(stage + '/' + item.path) !== hashFile(directory + '/' + item.path)) throw error
    }
  }
  for (const item of outputs) {
    item.path = directory + '/' + item.path
    item.url = item.path.slice('public'.length)
  }
  return { version: 1, settings: { stillQuality, frameQuality, frameMaxWidth: maxWidth },
    images, videos, vectors, sequences }
}

function pruneUnreferencedPrepared(manifest) {
  if (!existsSync(preparedRoot)) return
  const activeDirs = new Set()
  for (const img of manifest.images) {
    const match = img.optimized?.path?.match(/^public\/assets\/prepared\/([^/]+)\//)
    if (match) activeDirs.add(match[1])
  }
  for (const seq of manifest.sequences) {
    for (const frame of seq.frames) {
      const match = frame.path?.match(/^public\/assets\/prepared\/([^/]+)\//)
      if (match) activeDirs.add(match[1])
    }
  }
  for (const entry of readdirSync(preparedRoot, { withFileTypes: true })) {
    if (entry.isDirectory() && !activeDirs.has(entry.name)) {
      rmSync(preparedRoot + '/' + entry.name, { recursive: true, force: true })
    }
  }
}

mkdirSync(publicAssets, { recursive: true })
const temp = mkdtempSync(path.resolve(root, '.asset-prep-'))
try {
  const stage = temp + '/media'
  mkdirSync(stage)
  const manifest = prepare(stage)
  const stagedManifest = path.join(temp, 'asset-manifest.json')
  writeFileSync(stagedManifest, JSON.stringify(manifest, null, 2) + '\n')
  try { renameSync(stagedManifest, manifestPath) }
  catch (error) {
    if (error.code !== 'EPERM') throw error
    writeFileSync(manifestPath, readFileSync(stagedManifest))
  }
  pruneUnreferencedPrepared(manifest)
  console.log('Prepared', manifest.images.length, 'stills and', manifest.sequences.map(s => s.frameCount).join('/'), 'sequence frames.')
} finally {
  if (path.dirname(temp) === path.resolve(root) && path.basename(temp).startsWith('.asset-prep-')) {
    rmSync(temp, { recursive: true, force: true })
  }
}
