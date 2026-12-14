import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { supabaseSource } from './data/supabase';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App source={supabaseSource} />
  </StrictMode>,
);
