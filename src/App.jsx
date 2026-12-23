import { useEffect, useRef, useState } from 'react'
import { version } from '../package.json'

// "0.6.0" -> "v0.6". Третє число у футері — версія звуку, її беремо з файлу
const APP_VERSION = 'v' + version.split('.').slice(0, 2).join('.')

// Останні 5 секунд запису звук затихає, перші 5 — наростає.
// На цей час накладаємо один запис на інший, щоб не було чутно стику.
const OVERLAP_SECONDS = 5

// Формати за пріоритетом: якщо перший не підійшов, беремо наступний
const FORMATS = [
  { name: 'OGG', file: './white-noise.ogg', type: 'audio/ogg; codecs=opus' },
  { name: 'MP3', file: './white-noise.mp3', type: 'audio/mpeg' },
].filter((format) => new Audio().canPlayType(format.type) !== '')

// Звичайна функція: 3661 -> "01:01:01"
function formatTime(totalSeconds) {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = Math.floor(totalSeconds % 60)
  return [hours, minutes, seconds]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}

// Версія звуку записана на початку самого файлу (див. scripts/make-noise.js).
// Читаємо її звідти, тому вона завжди відповідає саме завантаженому файлу
function readSoundVersion(data) {
  const start = new TextDecoder('latin1').decode(data.slice(0, 4096))
  const match = start.match(/SOFTEN_ABOVE_HZ[=\0](\d+)Hz/)
  return match ? match[1] : null
}

export default function App() {
  // useState — дані, від зміни яких React перемальовує екран
  const [formatIndex, setFormatIndex] = useState(0)
  const [audioUrl, setAudioUrl] = useState(null)
  const [soundVersion, setSoundVersion] = useState(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [secondsPassed, setSecondsPassed] = useState(0)

  // useRef — значення, зміна яких екран НЕ перемальовує
  const playersRef = useRef([]) // два елементи <audio>, грають по черзі
  const currentRef = useRef(0) // номер того, що грає зараз: 0 або 1
  const isSwitchingRef = useRef(false) // чи саме зараз запускаємо інший
  const startedAtRef = useRef(0) // момент, від якого рахуємо час

  // Це не стан, а обчислення: формати скінчилися — format буде undefined
  const format = FORMATS[formatIndex]

  function tryNextFormat() {
    setIsPlaying(false)
    setAudioUrl(null)
    setFormatIndex(formatIndex + 1)
  }

  // useEffect з [format] виконується на початку і щоразу, як змінився format.
  // Завантажуємо файл ПОВНІСТЮ в пам'ять: далі інтернет не потрібен.
  useEffect(() => {
    if (!format) return
    let url = null
    let cancelled = false

    async function loadSound() {
      try {
        const response = await fetch(format.file)
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const data = await response.arrayBuffer() // чекаємо на весь файл
        if (cancelled) return
        // Локальна адреса файлу в пам'яті
        url = URL.createObjectURL(new Blob([data], { type: format.type }))
        currentRef.current = 0
        setSoundVersion(readSoundVersion(data))
        setAudioUrl(url)
      } catch {
        if (!cancelled) tryNextFormat()
      }
    }

    loadSound()

    // Прибирання: виконається перед зміною формату або зникненням компонента
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [format])

  function getCurrent() {
    return playersRef.current[currentRef.current]
  }

  function getOther() {
    return playersRef.current[1 - currentRef.current]
  }

  async function start() {
    const current = getCurrent()
    // Телефони дозволяють звук лише після дотику. load() під час натискання
    // «знайомить» браузер з другим програвачем, щоб потім запустити його самим
    getOther().load()
    current.loop = true
    try {
      await current.play()
    } catch {
      return // натиснули паузу до старту або спрацює onError нижче
    }
    // Після паузи продовжуємо з того часу, на якому зупинилися
    startedAtRef.current = Date.now() - secondsPassed * 1000
    setIsPlaying(true)
  }

  function stop() {
    playersRef.current.forEach((player) => player?.pause())
    setIsPlaying(false)
  }

  // Клік по таймеру: рахуємо час від нуля, звук при цьому не змінюється
  function resetTimer() {
    startedAtRef.current = Date.now()
    setSecondsPassed(0)
  }

  // Запускаємо другий програвач, поки перший затихає
  async function startOverlap() {
    if (isSwitchingRef.current) return
    isSwitchingRef.current = true
    const current = getCurrent()
    const next = getOther()
    try {
      next.currentTime = 0
      next.loop = true
      await next.play()
      current.loop = false // дограє до кінця і зупиниться
      currentRef.current = 1 - currentRef.current
    } catch {
      // Телефон не дозволив: не страшно, current має loop і почне спочатку
    }
    isSwitchingRef.current = false
  }

  // Спрацьовує кілька разів на секунду, поки грає звук.
  // Рахуємо за годинником, бо у фоні телефон сповільнює таймери.
  function handleTimeUpdate(event) {
    const player = event.currentTarget
    if (player !== getCurrent() || player.paused) return

    setSecondsPassed(Math.floor((Date.now() - startedAtRef.current) / 1000))

    if (player.currentTime >= player.duration - OVERLAP_SECONDS) startOverlap()
  }

  // Звук зупинив телефон (наприклад, дзвінок) — зупиняємо обидва програвачі
  function handlePause(event) {
    if (event.currentTarget === getCurrent()) stop()
  }

  // Назва і кнопки на заблокованому екрані телефона.
  // Без [] виконується після кожного малювання, тому start завжди «свіжа»
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    navigator.mediaSession.metadata ??= new MediaMetadata({ title: 'Білий шум' })
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused'
    navigator.mediaSession.setActionHandler('play', audioUrl ? start : null)
    navigator.mediaSession.setActionHandler('pause', audioUrl ? stop : null)
  })

  let status = 'Не вдалося завантажити звук. Оновіть сторінку.'
  if (format) status = 'Завантажую звук на пристрій…'
  if (audioUrl) status = `Звук у форматі ${format.name} завантажено.`

  // JSX — розмітка, схожа на HTML. У {дужках} — звичайний JavaScript
  // Компонент повертає один елемент, тому main і footer загорнуті у <>...</>
  return (
    <>
      <main>
        <h1>Білий шум</h1>
        <button className="time" onClick={resetTimer} title="Обнулити час">
          {formatTime(secondsPassed)}
        </button>

        <button className="play" onClick={isPlaying ? stop : start} disabled={!audioUrl}>
          {isPlaying ? 'Пауза' : 'Увімкнути'}
        </button>

        {/* {' '} — пробіл: сам React переноси рядків у розмітці ігнорує */}
        <p className="status" role="status">
          <span>{status}</span>{' '}
          {audioUrl && <span>Інтернет більше не потрібен.</span>}
        </p>

        {/* Два однакові програвачі. map перетворює масив на елементи,
            а key допомагає React їх розрізняти */}
        {audioUrl &&
          [0, 1].map((index) => (
            <audio
              key={index}
              ref={(element) => {
                playersRef.current[index] = element
              }}
              src={audioUrl}
              preload="auto"
              onTimeUpdate={handleTimeUpdate}
              onPause={handlePause}
              onError={tryNextFormat}
            />
          ))}
      </main>

      <footer>
        {APP_VERSION}
        {audioUrl && soundVersion && `.${soundVersion}`}
      </footer>
    </>
  )
}
