import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './style.css'

// Точка входу: малюємо компонент App всередині <div id="root">
createRoot(document.getElementById('root')).render(<App />)
