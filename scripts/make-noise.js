// Створює public/white-noise.wav: 3 хвилини білого шуму.
// Білий шум — це просто випадкові числа, тому стик на повторі без клацання.
// Запуск: npm run make-noise
import { writeFileSync } from 'node:fs'

const SAMPLE_RATE = 32000 // вимірів звуку на секунду
const SECONDS = 180
const VOLUME = 0.25 // від 0 до 1

const dataSize = SAMPLE_RATE * SECONDS * 2 // 2 байти на кожен вимір
const wav = Buffer.alloc(44 + dataSize)

// Стандартний заголовок WAV (44 байти)
wav.write('RIFF', 0)
wav.writeUInt32LE(36 + dataSize, 4)
wav.write('WAVEfmt ', 8)
wav.writeUInt32LE(16, 16) // розмір блоку fmt
wav.writeUInt16LE(1, 20) // PCM, без стиснення
wav.writeUInt16LE(1, 22) // 1 канал (моно)
wav.writeUInt32LE(SAMPLE_RATE, 24)
wav.writeUInt32LE(SAMPLE_RATE * 2, 28) // байтів на секунду
wav.writeUInt16LE(2, 32) // байтів на вимір
wav.writeUInt16LE(16, 34) // бітів на вимір
wav.write('data', 36)
wav.writeUInt32LE(dataSize, 40)

for (let i = 44; i < wav.length; i += 2) {
  const random = Math.random() * 2 - 1 // від -1 до 1
  wav.writeInt16LE(Math.round(random * VOLUME * 32767), i)
}

writeFileSync(new URL('../public/white-noise.wav', import.meta.url), wav)
console.log(`Готово: ${(wav.length / 1e6).toFixed(1)} МБ`)
