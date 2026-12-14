import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/shared/fonts.css';
import '@/shared/styles/tokens.css';
import '@/shared/styles/page.css';
import '@/shared/styles/quiz.css';
import '@/app/app.css';
import { App } from '@/app/App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
