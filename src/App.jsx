import { useEffect, useRef, useState } from 'react'
import { version } from '../package.json'

// "0.6.0" -> "v0.6". Третє число у футері — версія звуку, її беремо з файлу
const APP_VERSION = 'v' + version.split('.').slice(0, 2).join('.')

// Останні 5 секунд запису звук затихає, перші 5 — наростає.
// На цей час накладаємо один запис на інший, щоб не було чутно стику.
const OVERLAP_SECONDS = 5

// За скільки секунд до кінця запису перевіряти, чи є на сайті новий звук
const CHECK_SECONDS = 60

// Скільки байтів на початку файлу досить, щоб відрізнити один звук від іншого
const HEAD_BYTES = 4096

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

async function fetchBytes(file, options) {
  const response = await fetch(file, options)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.arrayBuffer() // чекаємо на всі дані
}

// Початок файлу як текст
function readHead(data) {
  return new TextDecoder('latin1').decode(data.slice(0, HEAD_BYTES))
}

// Завантажує файл ПОВНІСТЮ в пам'ять: далі інтернет не потрібен.
// no-cache: браузер спитає сервер, чи файл не змінився, і лише тоді візьме кеш
async function downloadSound(format) {
  const data = await fetchBytes(format.file, { cache: 'no-cache' })
  const head = readHead(data)
  // Версія записана в самому файлі (див. scripts/make-noise.js), тому вона
  // завжди відповідає саме завантаженому звуку
  const match = head.match(/SOFTEN_ABOVE_HZ[=\0](\d+)Hz/)
  return {
    head,
    version: match ? match[1] : null,
    // Локальна адреса файлу в пам'яті
    url: URL.createObjectURL(new Blob([data], { type: format.type })),
  }
}

// Завантажує лише початок файлу, щоб дешево дізнатися, чи він змінився
async function downloadHead(format) {
  const headers = { Range: `bytes=0-${HEAD_BYTES - 1}` }
  return readHead(await fetchBytes(format.file, { headers, cache: 'no-store' }))
}

export default function App() {
  // useState — дані, від зміни яких React перемальовує екран
  const [formatIndex, setFormatIndex] = useState(0)
  const [sound, setSound] = useState(null) // звук, який грає зараз
  const [isPlaying, setIsPlaying] = useState(false)
  const [secondsPassed, setSecondsPassed] = useState(0)

  // useRef — значення, зміна яких екран НЕ перемальовує
  const playersRef = useRef([]) // два елементи <audio>, грають по черзі
  const playerSoundsRef = useRef([null, null]) // який звук у якому програвачі
  const currentRef = useRef(0) // номер того, що грає зараз: 0 або 1
  const newestRef = useRef(null) // найновіший завантажений звук
  const knownHeadRef = useRef('') // початок останнього завантаженого файлу
  const isCheckedRef = useRef(false) // чи вже шукали новий звук у цьому колі
  const isSwitchingRef = useRef(false) // чи саме зараз запускаємо інший
  const startedAtRef = useRef(0) // момент, від якого рахуємо час

  // Це не стан, а обчислення: формати скінчилися — format буде undefined
  const format = FORMATS[formatIndex]

  function tryNextFormat() {
    setIsPlaying(false)
    setSound(null)
    setFormatIndex(formatIndex + 1)
  }

  // Кладе звук у програвач із номером index
  function setPlayerSound(index, newSound) {
    const oldSound = playerSoundsRef.current[index]
    if (oldSound === newSound) return
    playerSoundsRef.current[index] = newSound
    playersRef.current[index].src = newSound.url
    // Старий звук більше ніде не потрібен — звільняємо пам'ять
    if (oldSound && !playerSoundsRef.current.includes(oldSound)) {
      URL.revokeObjectURL(oldSound.url)
    }
  }

  // useEffect з [format] виконується на початку і щоразу, як змінився format
  useEffect(() => {
    if (!format) return
    let cancelled = false

    async function loadSound() {
      try {
        const loaded = await downloadSound(format)
        if (cancelled) return
        currentRef.current = 0
        newestRef.current = loaded
        knownHeadRef.current = loaded.head
        setPlayerSound(0, loaded)
        setPlayerSound(1, loaded)
        setSound(loaded)
      } catch {
        if (!cancelled) tryNextFormat()
      }
    }

    loadSound()

    // Прибирання: виконається перед зміною формату або зникненням компонента
    return () => {
      cancelled = true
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
    playersRef.current.forEach((player) => player.pause())
    setIsPlaying(false)
  }

  // Клік по таймеру: рахуємо час від нуля, звук при цьому не змінюється
  function resetTimer() {
    startedAtRef.current = Date.now()
    setSecondsPassed(0)
  }

  // Кладе найновіший звук у програвач, який зараз мовчить
  function prepareOther() {
    if (isSwitchingRef.current || !getOther().paused) return
    setPlayerSound(1 - currentRef.current, newestRef.current)
  }

  // Якщо на сайті опублікували новий звук, наступний програвач увімкне його
  async function checkForNewSound() {
    prepareOther()
    try {
      const head = await downloadHead(format)
      if (head === knownHeadRef.current) return
      const loaded = await downloadSound(format)
      knownHeadRef.current = loaded.head
      newestRef.current = loaded
      prepareOther()
    } catch {
      // Немає інтернету: граємо те, що є, і спробуємо в наступному колі
    }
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
      setSound(playerSoundsRef.current[currentRef.current])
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

    const secondsToEnd = player.duration - player.currentTime
    if (secondsToEnd > CHECK_SECONDS) {
      isCheckedRef.current = false
    } else if (!isCheckedRef.current) {
      isCheckedRef.current = true
      checkForNewSound()
    }
    if (secondsToEnd <= OVERLAP_SECONDS) startOverlap()
  }

  // Звук зупинив телефон (наприклад, дзвінок) — зупиняємо обидва програвачі
  function handlePause(event) {
    if (event.currentTarget === getCurrent()) stop()
  }

  function handleError(event) {
    if (event.currentTarget === getCurrent()) {
      tryNextFormat()
      return
    }
    // Зіпсований саме новий звук: повертаємо той, що грає зараз
    newestRef.current = playerSoundsRef.current[currentRef.current]
    setPlayerSound(1 - currentRef.current, newestRef.current)
  }

  // Назва і кнопки на заблокованому екрані телефона.
  // Без [] виконується після кожного малювання, тому start завжди «свіжа»
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    navigator.mediaSession.metadata ??= new MediaMetadata({ title: 'Білий шум' })
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused'
    navigator.mediaSession.setActionHandler('play', sound ? start : null)
    navigator.mediaSession.setActionHandler('pause', sound ? stop : null)
  })

  let status = 'Не вдалося завантажити звук. Оновіть сторінку.'
  if (format) status = 'Завантажую звук на пристрій…'
  if (sound) status = `Звук у форматі ${format.name} завантажено.`

  // JSX — розмітка, схожа на HTML. У {дужках} — звичайний JavaScript
  // Компонент повертає один елемент, тому main і footer загорнуті у <>...</>
  return (
    <>
      <main>
        <h1>Білий шум</h1>
        <button className="time" onClick={resetTimer} title="Обнулити час">
          {formatTime(secondsPassed)}
        </button>

        <button className="play" onClick={isPlaying ? stop : start} disabled={!sound}>
          {isPlaying ? 'Пауза' : 'Увімкнути'}
        </button>

        {/* {' '} — пробіл: сам React переноси рядків у розмітці ігнорує */}
        <p className="status" role="status">
          <span>{status}</span>{' '}
          {sound && <span>Інтернет більше не потрібен.</span>}
        </p>

        {/* Два однакові програвачі. map перетворює масив на елементи,
            а key допомагає React їх розрізняти */}
        {[0, 1].map((index) => (
          <audio
            key={index}
            ref={(element) => {
              playersRef.current[index] = element
            }}
            preload="auto"
            onTimeUpdate={handleTimeUpdate}
            onPause={handlePause}
            onError={handleError}
          />
        ))}
      </main>

      <footer>
        {APP_VERSION}
        {sound?.version && `.${sound.version}`}
      </footer>
    </>
  )
}
