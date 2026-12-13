import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/shared/fonts.css';
import '@/shared/styles/tokens.css';
import '@/shared/styles/page.css';
import './popup.css';
import { Popup } from './Popup';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Popup />
  </StrictMode>,
);
