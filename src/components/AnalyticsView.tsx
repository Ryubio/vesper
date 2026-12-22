import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Zap,
  Clock,
  Cpu,
  Cloud,
  Trash2,
  RefreshCw,
  Play,
  Loader2,
  Trophy
} from 'lucide-react';
import { clearAnalyticsApi, fetchAnalyticsApi, streamSse } from '../api';
import type { AIModel, AnalyticsSummary } from '../types';

interface AnalyticsViewProps {
  models: AIModel[];
}

export function AnalyticsView({ models }: AnalyticsViewProps) {
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [benchIds, setBenchIds] = useState<string[]>([]);
  const [benching, setBenching] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setData(await fetchAnalyticsApi());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const onlineText = models.filter((m) => m.status === 'online' && m.category !== 'image');
    const localPick = onlineText.find((m) => m.category === 'local')?.id;
    const otherPicks = onlineText
      .filter((m) => m.id !== localPick)
      .reduce<string[]>((acc, m) => {
        if (acc.length < 2 && !acc.some((id) => id.startsWith(`${m.providerId}::`))) {
          acc.push(m.id);
        }
        return acc;
      }, []);
    const defaults = Array.from(new Set([localPick, ...otherPicks].filter(Boolean) as string[])).slice(0, 3);
    setBenchIds(defaults);
  }, [models]);

  const runQuickBenchmark = async () => {
    if (benchIds.length === 0 || benching) return;
    setBenching(true);
    const ctrl = new AbortController();
    try {
      await streamSse(
        '/api/run/compare',
        {
          targets: benchIds.map((id) => ({ targetKey: id, aiId: id, taskId: 'chat' })),
          prompt: 'Bir cümleyle yapay zekanın geleceğini özetle.',
          history: [],
          options: { temperature: 0.3 }
        },
        ctrl.signal,
        () => {}
      );
      await load();
    } finally {
      setBenching(false);
    }
  };

  const toggleBench = (id: string) => {
    setBenchIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(0, 4)));
  };

  const localPct =
    data && data.totalRuns > 0 ? Math.round((data.localRuns / data.totalRuns) * 100) : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-white">
            <BarChart3 className="h-5 w-5 text-emerald-400" />
            Hız, Kullanım & Benchmark Analitik Panosu
          </h1>
          <p className="text-[12.5px] text-zinc-400">
            Yerel ve bulut AI modellerinin yanıt süresi, hız ve kullanım istatistikleri.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-zinc-300 hover:bg-white/10"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={async () => {
              await clearAnalyticsApi();
              load();
            }}
            className="flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300 hover:bg-rose-500/20"
          >
            <Trash2 className="h-3.5 w-3.5" /> Sıfırla
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-white/[0.08] bg-card p-4">
          <div className="flex items-center justify-between text-[11.5px] text-zinc-400">
            <span>Toplam Çalıştırma</span>
            <Zap className="h-4 w-4 text-violet-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">{data?.totalRuns ?? 0}</div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-card p-4">
          <div className="flex items-center justify-between text-[11.5px] text-zinc-400">
            <span>Ortalama Süre</span>
            <Clock className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {data?.avgDurationMs ? `${(data.avgDurationMs / 1000).toFixed(1)} sn` : '—'}
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-card p-4">
          <div className="flex items-center justify-between text-[11.5px] text-zinc-400">
            <span>Yerel vs Bulut</span>
            <Cpu className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            %{localPct} <span className="text-[12px] font-normal text-zinc-500">Yerel</span>
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-card p-4">
          <div className="flex items-center justify-between text-[11.5px] text-zinc-400">
            <span>Toplam Token</span>
            <Cloud className="h-4 w-4 text-orange-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {data?.totalTokens ? data.totalTokens.toLocaleString('tr-TR') : 0}
          </div>
        </div>
      </div>

      {/* Live Quick Speed Benchmark Box */}
      <div className="rounded-2xl border border-violet-500/25 bg-violet-500/[0.05] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-semibold text-white">⚡ Canlı Hız Yarışı (Quick Benchmark)</h2>
            <p className="text-[11.5px] text-zinc-400">
              En fazla 4 model seç ve aynı standart soruda gerçek yanıt sürelerini ölç.
            </p>
          </div>
          <button
            type="button"
            disabled={benching || benchIds.length === 0}
            onClick={runQuickBenchmark}
            className="flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-violet-500 disabled:opacity-45"
          >
            {benching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            {benching ? 'Test Çalışıyor...' : `Hız Testi Başlat (${benchIds.length})`}
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {models
            .filter((m) => m.status === 'online' && m.category !== 'image')
            .slice(0, 14)
            .map((m) => {
              const active = benchIds.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => toggleBench(m.id)}
                  className={`rounded-lg border px-2.5 py-1 text-[11.5px] transition ${
                    active
                      ? 'border-violet-400 bg-violet-500/25 text-white font-medium'
                      : 'border-white/10 bg-black/30 text-zinc-400 hover:text-white'
                  }`}
                >
                  {m.displayName}
                </button>
              );
            })}
        </div>
      </div>

      {/* Leaderboard */}
      <div className="rounded-2xl border border-white/[0.08] bg-card p-4 space-y-3">
        <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-white">
          <Trophy className="h-4 w-4 text-amber-400" />
          Model Performans Liderlik Tablosu
        </h2>

        {!data || data.leaderboard.length === 0 ? (
          <div className="py-10 text-center text-[12.5px] text-zinc-500">
            Henüz kayıtlı performans verisi yok. Komuta ekranından bir görev çalıştır veya yukarıdan Hız Testi başlat.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-white/[0.07] text-[11px] uppercase text-zinc-500">
                  <th className="pb-2">Model</th>
                  <th className="pb-2">Tür</th>
                  <th className="pb-2">Kullanım</th>
                  <th className="pb-2">Ort. Süre</th>
                  <th className="pb-2">Hız (kar/sn)</th>
                  <th className="pb-2">Toplam Token</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {data.leaderboard.map((row) => (
                  <tr key={row.aiId} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 font-medium text-white">
                      {row.model}{' '}
                      <span className="text-[11px] font-normal text-zinc-500">· {row.provider}</span>
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10.5px] ${
                          row.isLocal
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-sky-500/15 text-sky-300'
                        }`}
                      >
                        {row.isLocal ? 'Yerel' : 'Bulut'}
                      </span>
                    </td>
                    <td className="py-2.5 font-mono text-zinc-300">{row.runs}</td>
                    <td className="py-2.5 font-mono text-sky-300">
                      {(row.avgDurationMs / 1000).toFixed(2)} sn
                    </td>
                    <td className="py-2.5 font-mono text-emerald-300">{row.avgCharsPerSec}</td>
                    <td className="py-2.5 font-mono text-zinc-400">
                      {row.totalTokens.toLocaleString('tr-TR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
