import { useEffect, useRef, useState } from 'react'

const TOTAL_SECONDS = 10 * 60 * 60 // 10 годин

// Звичайна функція: 3661 -> "01:01:01"
function formatTime(totalSeconds) {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = Math.floor(totalSeconds % 60)
  return [hours, minutes, seconds]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}

export default function App() {
  // useState — дані, від зміни яких React перемальовує екран
  const [audioUrl, setAudioUrl] = useState(null)
  const [error, setError] = useState(false)
  const [isPlaying, setIsPlaying] = useState(false)
  const [secondsLeft, setSecondsLeft] = useState(TOTAL_SECONDS)

  // useRef — значення, зміна яких екран НЕ перемальовує
  const audioRef = useRef(null) // сам елемент <audio>
  const endsAtRef = useRef(0) // момент, коли треба зупинитися

  // useEffect з [] виконується один раз, після появи компонента на екрані.
  // Завантажуємо файл ПОВНІСТЮ в пам'ять: далі інтернет не потрібен.
  useEffect(() => {
    let url = null
    let cancelled = false

    async function loadSound() {
      try {
        const response = await fetch('./white-noise.wav')
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const blob = await response.blob() // чекаємо на весь файл
        if (cancelled) return
        url = URL.createObjectURL(blob) // локальна адреса файлу в пам'яті
        setAudioUrl(url)
      } catch {
        if (!cancelled) setError(true)
      }
    }

    loadSound()

    // Прибирання: виконається, коли компонент зникне з екрана
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [])

  async function handleClick() {
    const audio = audioRef.current
    if (!audio.paused) {
      audio.pause()
      return
    }
    try {
      await audio.play()
    } catch (e) {
      // AbortError — це просто пауза, натиснута до старту звуку
      if (e.name !== 'AbortError') setError(true)
    }
  }

  // Події <audio> спрацьовують і від нашої кнопки, і від кнопок
  // на заблокованому екрані, тому стан змінюємо саме тут
  function handlePlay() {
    endsAtRef.current = Date.now() + secondsLeft * 1000
    setIsPlaying(true)

    // Назва на заблокованому екрані телефона
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: 'Білий шум' })
    }
  }

  // Спрацьовує кілька разів на секунду, поки грає звук.
  // Рахуємо за годинником, бо у фоні телефон сповільнює таймери.
  function handleTimeUpdate() {
    const audio = audioRef.current
    if (audio.paused) return
    const left = Math.ceil((endsAtRef.current - Date.now()) / 1000)
    if (left > 0) {
      setSecondsLeft(left)
    } else {
      audio.pause()
      setSecondsLeft(TOTAL_SECONDS)
    }
  }

  let status = 'Завантажую звук на пристрій…'
  if (audioUrl) status = 'Звук завантажено. Інтернет більше не потрібен.'
  if (error) status = 'Сталася помилка. Оновіть сторінку.'

  // JSX — розмітка, схожа на HTML. У {дужках} — звичайний JavaScript
  return (
    <main>
      <h1>Білий шум</h1>
      <p className="time">{formatTime(secondsLeft)}</p>

      <button onClick={handleClick} disabled={!audioUrl}>
        {isPlaying ? 'Пауза' : 'Увімкнути'}
      </button>

      <p className="status" role="status">{status}</p>

      {/* loop повторює файл по колу */}
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          loop
          onPlay={handlePlay}
          onPause={() => setIsPlaying(false)}
          onTimeUpdate={handleTimeUpdate}
        />
      )}
    </main>
  )
}
