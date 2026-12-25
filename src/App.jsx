import { useEffect, useRef, useState } from 'react'
import { version } from '../package.json'

// "0.6.0" -> "v0.6". Третє число у футері — версія звуку, її беремо з файлу
const APP_VERSION = 'v' + version.split('.').slice(0, 2).join('.')

// Останні 5 секунд запису звук затихає, перші 5 — наростає.
// На цей час накладаємо один запис на інший, щоб не було чутно стику.
const OVERLAP_SECONDS = 5

// Скільки секунд попередній звук ще грає після вибору іншої частоти
const SWITCH_SECONDS = 3

// За скільки секунд до кінця запису перевіряти, чи є на сайті новий звук
const CHECK_SECONDS = 60

// Скільки байтів на початку файлу досить, щоб відрізнити один звук від іншого
const HEAD_BYTES = 4096

// Варіанти звуку для вибору. Самі частоти задано у scripts/make-noise.js
const CHOICES = [
  { id: 'high', name: 'Високі частоти' },
  { id: 'middle', name: 'Середні частоти' },
  { id: 'low', name: 'Низькі частоти' },
  { id: 'lowest', name: 'Дуже низькі частоти' },
]
const DEFAULT_CHOICE = 'middle'
const STORAGE_KEY = 'white-noise-choice'

// Формати за пріоритетом: якщо перший не підійшов, беремо наступний
const FORMATS = [
  { name: 'OGG', extension: 'ogg', type: 'audio/ogg; codecs=opus' },
  { name: 'MP3', extension: 'mp3', type: 'audio/mpeg' },
].filter((format) => new Audio().canPlayType(format.type) !== '')

// Вибір зберігаємо у браузері, щоб він лишився після закриття сторінки.
// try потрібен, бо браузер може заборонити сайту зберігати дані
function readSavedChoice() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (CHOICES.some((choice) => choice.id === saved)) return saved
  } catch {
    // Нічого не збережено — беремо звичайний варіант
  }
  return DEFAULT_CHOICE
}

function saveChoice(id) {
  try {
    localStorage.setItem(STORAGE_KEY, id)
  } catch {
    // Не збереглося: вибір діятиме, доки відкрита сторінка
  }
}

function wait(seconds) {
  return new Promise((resolve) => setTimeout(resolve, seconds * 1000))
}

function getFile(id, format) {
  return `./white-noise-${id}.${format.extension}`
}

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
async function downloadSound(id, format) {
  const data = await fetchBytes(getFile(id, format), { cache: 'no-cache' })
  const head = readHead(data)
  // Версія записана в самому файлі (див. scripts/make-noise.js), тому вона
  // завжди відповідає саме завантаженому звуку
  const match = head.match(/SOFTEN_ABOVE_HZ[=\0](\d+)Hz/)
  return {
    id,
    head,
    version: match ? match[1] : null,
    // Локальна адреса файлу в пам'яті
    url: URL.createObjectURL(new Blob([data], { type: format.type })),
  }
}

// Завантажує лише початок файлу, щоб дешево дізнатися, чи він змінився
async function downloadHead(id, format) {
  const headers = { Range: `bytes=0-${HEAD_BYTES - 1}` }
  return readHead(await fetchBytes(getFile(id, format), { headers, cache: 'no-store' }))
}

// Малюнки іконок: команди для SVG на полі 24×24
const ICONS = {
  play: 'M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  stop: 'M6 5h12a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
}

// Маленький компонент: name — це властивість (props), яку передає App
function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  )
}

export default function App() {
  // useState — дані, від зміни яких React перемальовує екран
  const [formatIndex, setFormatIndex] = useState(0)
  const [choice, setChoice] = useState(readSavedChoice) // id з CHOICES
  const [loadedIds, setLoadedIds] = useState([]) // які варіанти вже в пам'яті
  const [sound, setSound] = useState(null) // звук, який грає зараз
  const [isPlaying, setIsPlaying] = useState(false)
  const [secondsPassed, setSecondsPassed] = useState(0)

  // useRef — значення, зміна яких екран НЕ перемальовує
  const playersRef = useRef([]) // два елементи <audio>, грають по черзі
  const playerSoundsRef = useRef([null, null]) // який звук у якому програвачі
  const currentRef = useRef(0) // номер того, що грає зараз: 0 або 1
  const choiceRef = useRef(choice) // той самий вибір, але завжди найсвіжіший
  const soundsRef = useRef({}) // завантажені звуки: { high: …, low: … }
  const knownHeadsRef = useRef({}) // початок останнього файлу кожного варіанта
  const isCheckedRef = useRef(false) // чи вже шукали новий звук у цьому колі
  const isSwitchingRef = useRef(false) // чи саме зараз запускаємо інший
  const fadeTimerRef = useRef(0) // таймер, що стишує попередній звук
  const startedAtRef = useRef(0) // момент, від якого рахуємо час

  // Це не стан, а обчислення: формати скінчилися — format буде undefined
  const format = FORMATS[formatIndex]

  function tryNextFormat() {
    const oldSounds = Object.values(soundsRef.current)
    soundsRef.current = {}
    oldSounds.forEach(releaseSound)
    pause()
    setLoadedIds([])
    setSound(null)
    setFormatIndex(formatIndex + 1)
  }

  // Звільняє пам'ять, якщо звук більше ніде не потрібен
  function releaseSound(oldSound) {
    const isUsed =
      playerSoundsRef.current.includes(oldSound) ||
      Object.values(soundsRef.current).includes(oldSound)
    if (!isUsed) URL.revokeObjectURL(oldSound.url)
  }

  // Кладе звук у програвач із номером index
  function setPlayerSound(index, newSound) {
    const oldSound = playerSoundsRef.current[index]
    if (oldSound === newSound) return
    playerSoundsRef.current[index] = newSound
    playersRef.current[index].src = newSound.url
    if (oldSound) releaseSound(oldSound)
  }

  // Запам'ятовує щойно завантажений звук
  function addSound(loaded) {
    const oldSound = soundsRef.current[loaded.id]
    soundsRef.current[loaded.id] = loaded
    knownHeadsRef.current[loaded.id] = loaded.head
    if (oldSound) releaseSound(oldSound)
    setLoadedIds(Object.keys(soundsRef.current))
    syncPlayers()
  }

  // useEffect з [format] виконується на початку і щоразу, як змінився format
  useEffect(() => {
    if (!format) return
    let cancelled = false

    // Спершу завантажуємо вибраний варіант, щоб його вже можна було слухати,
    // а потім решту: тоді перемикати частоту можна й без інтернету
    async function loadSounds() {
      const ids = [choiceRef.current, ...CHOICES.map(({ id }) => id)]
      for (const id of ids) {
        while (!soundsRef.current[id]) {
          try {
            const loaded = await downloadSound(id, format)
            if (cancelled) return
            addSound(loaded)
          } catch {
            if (cancelled) return
            if (id === ids[0]) return tryNextFormat()
            await wait(30) // зник інтернет: згодом спробуємо ще раз
            if (cancelled) return
          }
        }
      }
    }

    loadSounds()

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
    syncPlayers() // раптом вибір змінили, поки звук запускався
  }

  function pause() {
    clearInterval(fadeTimerRef.current)
    playersRef.current.forEach((player) => player.pause())
    setIsPlaying(false)
  }

  // Стоп — це пауза плюс повернення на початок: і звуку, і таймера
  function stop() {
    pause()
    playersRef.current.forEach((player) => {
      player.currentTime = 0
    })
    setSecondsPassed(0)
  }

  // Клік по таймеру: рахуємо час від нуля, звук при цьому не змінюється
  function resetTimer() {
    startedAtRef.current = Date.now()
    setSecondsPassed(0)
  }

  // Узгоджує програвачі з вибором у списку. Можна викликати будь-коли:
  // якщо зараз не час, функцію викличе handlePause, коли другий замовкне
  function syncPlayers() {
    const wanted = soundsRef.current[choiceRef.current]
    if (!wanted || isSwitchingRef.current) return
    const otherIndex = 1 - currentRef.current

    if (getCurrent().paused) {
      setPlayerSound(currentRef.current, wanted)
      setPlayerSound(otherIndex, wanted)
      setSound(wanted)
    } else if (getOther().paused) {
      setPlayerSound(otherIndex, wanted)
      const playing = playerSoundsRef.current[currentRef.current]
      if (playing.id !== wanted.id) switchSound()
    }
  }

  // Якщо на сайті опублікували новий звук, наступний програвач увімкне його
  async function checkForNewSound() {
    syncPlayers()
    const id = choiceRef.current
    try {
      const head = await downloadHead(id, format)
      if (head === knownHeadsRef.current[id]) return
      addSound(await downloadSound(id, format))
    } catch {
      // Немає інтернету: граємо те, що є, і спробуємо в наступному колі
    }
  }

  // Запускає другий програвач і робить його поточним
  async function playOther() {
    isSwitchingRef.current = true
    const next = getOther()
    try {
      next.currentTime = 0
      next.volume = 1
      next.loop = true
      await next.play()
      currentRef.current = 1 - currentRef.current
      setSound(playerSoundsRef.current[currentRef.current])
    } finally {
      isSwitchingRef.current = false
    }
  }

  // Кінець запису: запускаємо другий програвач, поки перший затихає
  async function startOverlap() {
    if (isSwitchingRef.current) return
    const previous = getCurrent()
    try {
      await playOther()
      previous.loop = false // дограє до кінця і зупиниться
    } catch {
      // Телефон не дозволив: не страшно, previous має loop і почне спочатку
    }
  }

  // Вибрали іншу частоту: запускаємо новий звук, а попередній
  // за SWITCH_SECONDS стишуємо і вимикаємо
  async function switchSound() {
    const previous = getCurrent()
    try {
      await playOther()
    } catch (error) {
      // AbortError: паузу натиснули раніше, ніж новий звук устиг запуститися
      if (error.name === 'AbortError') syncPlayers()
      if (error.name !== 'NotAllowedError') return
      // Телефон не дозволив другий програвач: міняємо звук у першому
      setPlayerSound(currentRef.current, soundsRef.current[choiceRef.current])
      setSound(playerSoundsRef.current[currentRef.current])
      previous.play().catch(pause)
      return
    }

    const switchedAt = Date.now()
    fadeTimerRef.current = setInterval(() => {
      const progress = (Date.now() - switchedAt) / 1000 / SWITCH_SECONDS
      if (progress < 1) {
        // iPhone не дає змінювати гучність: там звук просто вимкнеться
        previous.volume = Math.cos((progress * Math.PI) / 2)
      } else {
        clearInterval(fadeTimerRef.current)
        previous.pause()
      }
    }, 50)
  }

  function handleChoice(event) {
    selectChoice(event.target.value)
    syncPlayers()
  }

  function selectChoice(id) {
    choiceRef.current = id
    setChoice(id)
    saveChoice(id)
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

  function handlePause(event) {
    if (event.currentTarget === getCurrent()) {
      // Звук зупинив телефон (наприклад, дзвінок) — зупиняємо обидва програвачі
      if (event.currentTarget.paused) pause()
    } else {
      // Другий програвач звільнився: готуємо його до наступного запуску
      syncPlayers()
    }
  }

  function handleError(event) {
    if (event.currentTarget === getCurrent()) {
      tryNextFormat()
      return
    }
    // Зіпсований звук у другому програвачі: повертаємо той, що грає зараз
    const playing = playerSoundsRef.current[currentRef.current]
    if (playerSoundsRef.current[1 - currentRef.current] === playing) return
    soundsRef.current[playing.id] = playing
    selectChoice(playing.id)
    setPlayerSound(1 - currentRef.current, playing)
  }

  // Назва і кнопки на заблокованому екрані телефона.
  // Без [] виконується після кожного малювання, тому start завжди «свіжа»
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    navigator.mediaSession.metadata ??= new MediaMetadata({ title: 'Білий шум' })
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused'
    navigator.mediaSession.setActionHandler('play', sound ? start : null)
    navigator.mediaSession.setActionHandler('pause', sound ? pause : null)
    navigator.mediaSession.setActionHandler('stop', sound ? stop : null)
  })

  let status = 'Не вдалося завантажити звук. Оновіть сторінку.'
  if (format) status = 'Завантажую звук на пристрій…'
  if (sound) status = `Звук у форматі ${format.name} завантажено.`

  const isAllLoaded = loadedIds.length === CHOICES.length

  // JSX — розмітка, схожа на HTML. У {дужках} — звичайний JavaScript
  // Компонент повертає один елемент, тому main і footer загорнуті у <>...</>
  return (
    <>
      <main>
        <h1>Білий шум</h1>
        <button className="time" onClick={resetTimer} title="Обнулити час">
          {formatTime(secondsPassed)}
        </button>

        {/* Іконки зрозумілі без перекладу, а aria-label озвучить кнопку
            тим, хто користується програмою читання з екрана */}
        <div className="controls">
          <button
            className="play"
            onClick={isPlaying ? pause : start}
            disabled={!sound}
            aria-label={isPlaying ? 'Пауза' : 'Увімкнути'}
          >
            <Icon name={isPlaying ? 'pause' : 'play'} />
          </button>
          <button
            className="stop"
            onClick={stop}
            disabled={!isPlaying && secondsPassed === 0}
            aria-label="Зупинити"
          >
            <Icon name="stop" />
          </button>
        </div>

        {/* {' '} — пробіл: сам React переноси рядків у розмітці ігнорує */}
        <p className="status" role="status">
          <span>{status}</span>{' '}
          {sound && (
            <span>
              {isAllLoaded ? 'Інтернет більше не потрібен.' : 'Завантажую інші частоти…'}
            </span>
          )}
        </p>

        {/* Варіант можна вибрати, щойно його завантажено */}
        <select
          className="choice"
          aria-label="Частота звуку"
          value={choice}
          onChange={handleChoice}
          disabled={!sound}
        >
          {CHOICES.map(({ id, name }) => (
            <option key={id} value={id} disabled={!loadedIds.includes(id)}>
              {name}
            </option>
          ))}
        </select>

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
