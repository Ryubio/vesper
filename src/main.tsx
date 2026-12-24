import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { fetchRemoteMe } from './api';
import { PairScreen } from './components/PairScreen';
import { QuickWindow } from './components/QuickWindow';
import { applyTheme, cachedTheme } from './utils/theme';
import { startWindowLink } from './utils/windowLink';

applyTheme(cachedTheme());

/** Beklenmeyen bir hatada boş ekran yerine çıkış yolu gösterir. */
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(err: Error) {
    return { error: err.message || String(err) };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="vesper-bg flex flex-col items-center justify-center gap-3 p-6 text-center text-zinc-100">
        <h1 className="text-[18px] font-bold text-white">Ekran çizilirken bir hata oldu</h1>
        <p className="max-w-lg font-mono text-[12px] text-zinc-400">{this.state.error}</p>
        <p className="text-[13px] text-zinc-400">Sohbetlerin kayıtlı. Süren işler arkada devam ediyor.</p>
        <button type="button" onClick={() => location.reload()} className="rounded-xl bg-violet-600 px-4 py-2 text-[13px] font-semibold text-white">Yenile</button>
      </div>
    );
  }
}

const root = ReactDOM.createRoot(document.getElementById('root')!);
const isPc = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
const quick = isPc ? new URLSearchParams(location.search).get('hizli') : null;
if (isPc && quick === null) startWindowLink();

(isPc ? Promise.resolve({ remote: false, paired: true }) : fetchRemoteMe().catch(() => ({ remote: true, paired: false }))).then((me) =>
  root.render(
    <React.StrictMode>
      <ErrorBoundary>{quick !== null ? <QuickWindow id={quick} /> : me.remote && !me.paired ? <PairScreen /> : <App remote={me.remote} />}</ErrorBoundary>
    </React.StrictMode>
  )
);
