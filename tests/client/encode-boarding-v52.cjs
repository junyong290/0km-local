const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const ffmpeg = process.env.ZERO_TEST_FFMPEG || 'ffmpeg';
const out = path.resolve(__dirname, '../evidence/v52/flight');
const original = path.join(out, 'boarding-final.webm');
const mp4 = path.join(out, 'boarding-final.mp4');
const temporary = path.join(out, '.boarding-' + crypto.randomUUID() + '.pending.mp4');
const priorities = [];
async function ff(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      ffmpeg,
      ['-nostdin', '-hide_banner', '-loglevel', 'error', '-threads', '1', ...args],
      { windowsHide: true },
    );
    const out = [],
      err = [];
    child.once('spawn', () => {
      try {
        os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
        priorities.push(os.getPriority(child.pid));
      } catch {
        priorities.push(null);
      }
    });
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.once('error', reject);
    child.once('close', (exit) =>
      exit === 0
        ? resolve(Buffer.concat(out).toString())
        : reject(Error(Buffer.concat(err).toString())),
    );
  });
}
async function times(file) {
  const rows = (await ff(['-i', file, '-map', '0:v:0', '-c', 'copy', '-f', 'framecrc', '-']))
    .trim()
    .split(/\r?\n/);
  const rational = rows.find((s) => s.startsWith('#tb 0:')).match(/(\d+)\/(\d+)/);
  const toMs = (1000 * Number(rational[1])) / Number(rational[2]);
  return rows
    .filter((s) => s.trim() && !s.startsWith('#'))
    .map((s) => {
      const fields = s.split(',');
      return {
        ptsMs: Math.round(Number(fields[2]) * toMs),
        durationMs: Math.round(Number(fields[3]) * toMs),
      };
    })
    .sort((a, b) => a.ptsMs - b.ptsMs);
}
async function main() {
  await ff([
    '-y',
    '-i',
    original,
    '-map',
    '0:v:0',
    '-map',
    '0:a?',
    '-filter_threads',
    '1',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '17',
    '-preset',
    'veryfast',
    '-bf',
    '0',
    '-threads:v',
    '1',
    '-fps_mode:v',
    'passthrough',
    '-enc_time_base:v',
    '1:1000',
    '-video_track_timescale',
    '1000',
    '-c:a',
    'aac',
    '-movflags',
    '+faststart',
    temporary,
  ]);
  const a = await times(original),
    b = await times(temporary);
  if (!a.length || a.length !== b.length)
    throw Error('Frame count MP4/source ' + b.length + '/' + a.length);
  const mismatch = a.findIndex((f, i) => f.ptsMs !== b[i].ptsMs);
  if (mismatch >= 0)
    throw Error(
      'Presentation time differs at frame ' +
        mismatch +
        ': ' +
        a[mismatch].ptsMs +
        ' vs ' +
        b[mismatch].ptsMs +
        ' ms',
    );
  if (a.at(-1).durationMs !== b.at(-1).durationMs)
    throw Error(
      'Last frame duration differs: ' + a.at(-1).durationMs + ' vs ' + b.at(-1).durationMs + ' ms',
    );
  await ff(['-i', temporary, '-map', '0:v:0', '-f', 'null', '-']);
  fs.renameSync(temporary, mp4);
  const digest = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const result = {
    source: 'boarding-final.webm',
    output: 'boarding-final.mp4',
    codec: 'H.264, yuv420p, CRF 17',
    workerThreads: 1,
    osPriorities: priorities,
    frames: a.length,
    firstPtsMs: a[0].ptsMs,
    lastPtsMs: a.at(-1).ptsMs,
    endMs: a.at(-1).ptsMs + a.at(-1).durationMs,
    everyFrameTimestampMatches: true,
    decoded: true,
    sourceSha256: digest(original),
    outputSha256: digest(mp4),
  };
  fs.writeFileSync(path.join(out, 'video-equivalence.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
}
main().catch((e) => {
  if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  console.error(e);
  process.exitCode = 1;
});
