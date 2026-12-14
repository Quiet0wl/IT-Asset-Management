import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { createMemorySource } from './memory-source';
import { sampleData } from './sample-data';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App source={createMemorySource(sampleData())} />
  </StrictMode>,
);
