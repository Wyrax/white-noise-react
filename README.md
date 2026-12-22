# white-noise-react
White noise sound app

Навчальний застосунок на React: 10 годин білого шуму, який грає і без інтернету.

## Запуск на комп'ютері

```
npm install
npm run dev
```

## Що де лежить

| Файл | Навіщо |
| --- | --- |
| `src/App.jsx` | Весь застосунок. Починайте звідси |
| `src/main.jsx` | Вставляє `App` у сторінку |
| `src/style.css` | Вигляд |
| `public/white-noise.wav` | Звук, 3 хвилини по колу |
| `scripts/make-noise.js` | Створює цей звук |
| `.github/workflows/deploy.yml` | Публікує сайт на GitHub Pages |

## Що тут можна вивчити

- **Компонент і JSX**: функція `App` повертає розмітку.
- **`useState`**: змінився стан, і React перемалював екран.
- **`useEffect`**: завантаження файлу після появи сторінки.
- **`useRef`**: доступ до справжнього елемента `<audio>`.
- **Події**: `onClick`, `onPlay`, `onPause`, `onTimeUpdate`.

## Вправи

1. Змініть 10 годин на 8.
2. Додайте кнопку «Спочатку», яка повертає таймер на початок.
3. Додайте вибір тривалості: 1, 5 або 10 годин.
4. Винесіть таймер в окремий компонент `<Timer seconds={secondsLeft} />`.

## Публікація на GitHub Pages

1. Один раз увімкніть у репозиторії: Settings → Pages → Source → **GitHub Actions**.
2. Далі кожен `push` у гілку `main` сам збирає й оновлює сайт.

Адреса сайту: https://wyrax.github.io/white-noise-react/
