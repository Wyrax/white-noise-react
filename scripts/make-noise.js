// Створює по 3 хвилини білого шуму для кожного варіанта, у двох форматах:
//   public/white-noise-*.ogg — основний (кодек Opus)
//   public/white-noise-*.mp3 — резервний, його розуміють усі браузери
// Потрібна програма ffmpeg. Запуск: npm run make-noise
import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SAMPLE_RATE = 48000 // вимірів звуку на секунду
const SECONDS = 180
const FADE_SECONDS = 5 // має збігатися з OVERLAP_SECONDS у src/App.jsx

// softenAboveHz: чим менше число, тим нижчий і м'якший шум. Чистий білий шум
// здається занадто високим, тому частоти, вищі за цю (у герцах), приглушуємо.
// volume (від 0 до 1) підібрано так, щоб на слух усі варіанти були однаково гучні
const VARIANTS = [
  { id: 'high', softenAboveHz: 9000, volume: 0.3 },
  { id: 'middle', softenAboveHz: 6000, volume: 0.34 },
  { id: 'low', softenAboveHz: 3000, volume: 0.446 },
  { id: 'lowest', softenAboveHz: 1000, volume: 0.83 },
]

// Гучність у певну секунду: 0 -> 1 на початку, 1 -> 0 наприкінці.
// Синус, а не пряма лінія: коли кінець одного запису накладається на
// початок іншого, загальна гучність лишається сталою, без «провалу».
function fade(second) {
  const distanceToEdge = Math.min(second, SECONDS - second)
  const progress = Math.min(distanceToEdge / FADE_SECONDS, 1)
  return Math.sin((progress * Math.PI) / 2)
}

// Білий шум — це просто випадкові числа. Щоб пом'якшити його, рухаємось до
// кожного нового числа не повністю, а на частку step: різкі стрибки
// (високі частоти) згладжуються, повільні зміни (низькі) лишаються
function makeSamples({ softenAboveHz, volume }) {
  const step = 1 - Math.exp((-2 * Math.PI * softenAboveHz) / SAMPLE_RATE)
  let value = 0
  const samples = new Int16Array(SAMPLE_RATE * SECONDS)
  for (let i = 0; i < samples.length; i++) {
    const random = Math.random() * 2 - 1 // від -1 до 1
    value += step * (random - value)
    samples[i] = Math.round(value * volume * fade(i / SAMPLE_RATE) * 32767)
  }
  return samples
}

function encode(fileName, samples, softenAboveHz, codecOptions) {
  const path = fileURLToPath(new URL(`../public/${fileName}`, import.meta.url))
  const input = ['-f', 's16le', '-ar', String(SAMPLE_RATE), '-ac', '1', '-i', 'pipe:0']
  // Записуємо число всередину файлу: сторінка прочитає його для версії у футері
  const metadata = ['-metadata', `SOFTEN_ABOVE_HZ=${softenAboveHz}Hz`]
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...input, ...codecOptions, ...metadata, path], {
    input: Buffer.from(samples.buffer),
  })
  console.log(`${fileName}: ${(statSync(path).size / 1e6).toFixed(1)} МБ`)
}

for (const variant of VARIANTS) {
  const samples = makeSamples(variant)
  const name = `white-noise-${variant.id}`
  encode(`${name}.ogg`, samples, variant.softenAboveHz, ['-c:a', 'libopus', '-b:a', '96k'])
  encode(`${name}.mp3`, samples, variant.softenAboveHz, ['-c:a', 'libmp3lame', '-b:a', '128k'])
}
