import { useState } from 'react';
import { BrowserRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DataSourceProvider } from '@/data/DataSourceContext';
import type { DataSource } from '@/data/source';
import { ToastProvider } from '@/ui/Toast';
import { ThemeProvider } from './providers/ThemeProvider';
import { SessionProvider } from './providers/SessionProvider';
import { CompanyProvider } from './providers/CompanyProvider';
import { InLanguage, LanguageProvider } from './providers/LanguageProvider';
import { AppRoutes } from './router';
import '@/styles/tokens.css';
import '@/styles/base.css';

export function App({ source }: { source: DataSource }) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: { retry: 1, staleTime: 30 * 1000, refetchOnWindowFocus: source.mode === 'supabase' },
      mutations: { retry: 0 },
    },
  }));

  return (
    <DataSourceProvider source={source}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <ToastProvider>
            <SessionProvider>
              <LanguageProvider>
                <CompanyProvider>
                  <BrowserRouter>
                    <InLanguage>
                      <AppRoutes />
                    </InLanguage>
                  </BrowserRouter>
                </CompanyProvider>
              </LanguageProvider>
            </SessionProvider>
          </ToastProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </DataSourceProvider>
  );
}
