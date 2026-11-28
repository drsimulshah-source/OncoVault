import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { startUpdates } from './update';
import App from './App';
import './styles.css';

startUpdates();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
