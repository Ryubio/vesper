// API anahtarı istemeyen, kendi hesabınla giriş yapılan AI komut satırı araçları.
// Yeni bir araç desteklemek için bu listeye tek bir kayıt eklemek yeterli: tarama ve çalıştırma buradan beslenir.
import { runCli } from './platform.js';

const has = (perm, v) => perm === v;

/** Codex, hesaba açık modelleri ve her modelin efor seviyelerini kendisi listeler. */
async function codexModels(bin) {
  const { stdout } = await runCli(bin, ['debug', 'models'], { timeout: 12000 });
  const parsed = JSON.parse(stdout);
  return (parsed.models || parsed)
    .filter((m) => m.slug && m.visibility !== 'hide')
    .map((m) => ({
      key: m.slug,
      name: m.display_name || m.slug,
      efforts: (m.supported_reasoning_levels || []).map((e) => e.effort),
      defaultEffort: m.default_reasoning_level
    }));
}

async function openCodeModels(bin) {
  const { stdout } = await runCli(bin, ['models'], { timeout: 12000 });
  return stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^[\w.-]+\/\S+$/.test(l))
    .slice(0, 80)
    .map((key) => ({ key, name: key.split('/').slice(1).join('/') }));
}

const COPILOT_EFFORTS = ['low', 'medium', 'high', 'xhigh'];

/**
 * bins      : aranacak program adları
 * login     : giriş komutunun argümanları (arayüzdeki "Giriş Yap" düğmesi terminalde bunu açar)
 * loggedIn  : oturum kontrolü (yoksa kurulu olması yeterli sayılır)
 * models    : canlı model listesi (yoksa / hata verirse `fallback`)
 * args      : { prompt, model, effort, perm, images } → program argümanları (images yalnızca imageArgs: true ise dolu)
 * stdin     : true ise istek argüman yerine standart girdiden verilir (uzun istekler için)
 * needsFull : araç onay sormadan işlem yaptığı için yalnızca "Tam Yetki" modunda çalıştırılır
 */
export const CLI_CATALOG = [
  {
    id: 'codex-cli',
    name: 'OpenAI Codex',
    account: 'ChatGPT',
    bins: ['codex'],
    accent: 'sky',
    login: ['login'],
    loggedIn: async (bin) => (await runCli(bin, ['login', 'status'], { timeout: 60_000 })).code === 0,
    models: codexModels,
    stdin: true,
    apiEnv: { OPENAI_API_KEY: 'openai' },
    imageArgs: true,
    args: ({ model, effort, perm, images }) => [
      'exec',
      '--skip-git-repo-check',
      ...images.flatMap((f) => ['-i', f]),
      ...(model ? ['--model', model] : []),
      ...(effort ? ['-c', `model_reasoning_effort="${effort}"`] : []),
      ...(has(perm, 'bypassPermissions')
        ? ['--dangerously-bypass-approvals-and-sandbox']
        : ['--sandbox', has(perm, 'acceptEdits') ? 'workspace-write' : 'read-only']),
      '-'
    ]
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    account: 'Google',
    bins: ['gemini'],
    accent: 'blue',
    login: [],
    fallback: [
      { key: 'default', name: 'Gemini (Otomatik)' },
      { key: 'pro', name: 'Gemini Pro' },
      { key: 'flash', name: 'Gemini Flash' }
    ],
    stdin: true,
    apiEnv: { GEMINI_API_KEY: 'gemini' },
    args: ({ model, perm }) => [
      ...(model ? ['-m', model] : []),
      '--approval-mode',
      has(perm, 'bypassPermissions') ? 'yolo' : has(perm, 'acceptEdits') ? 'auto_edit' : 'default'
    ]
  },
  {
    id: 'qwen-cli',
    name: 'Qwen Code',
    account: 'Qwen',
    bins: ['qwen'],
    accent: 'purple',
    login: [],
    stdin: true,
    args: ({ model, perm }) => [
      ...(model ? ['-m', model] : []),
      '--approval-mode',
      has(perm, 'bypassPermissions') ? 'yolo' : has(perm, 'acceptEdits') ? 'auto-edit' : 'plan'
    ]
  },
  {
    id: 'copilot-cli',
    name: 'GitHub Copilot',
    account: 'GitHub',
    bins: ['copilot'],
    accent: 'zinc',
    login: ['login'],
    fallback: [{ key: 'auto', name: 'Copilot (Otomatik)', efforts: COPILOT_EFFORTS, defaultEffort: 'medium' }],
    args: ({ prompt, model, effort, perm }) => [
      '-p', prompt, '-s',
      ...(model ? ['--model', model] : []),
      ...(effort ? ['--reasoning-effort', effort] : []),
      ...(has(perm, 'bypassPermissions') ? ['--allow-all-tools'] : has(perm, 'acceptEdits') ? ['--allow-tool=write'] : [])
    ]
  },
  {
    id: 'cursor-cli',
    name: 'Cursor Agent',
    account: 'Cursor',
    bins: ['cursor-agent'],
    accent: 'teal',
    login: ['login'],
    args: ({ prompt, model, perm }) => [
      '-p', prompt, '--output-format', 'text',
      ...(model ? ['--model', model] : []),
      ...(has(perm, 'bypassPermissions') ? ['--force'] : [])
    ]
  },
  {
    id: 'opencode-cli',
    name: 'OpenCode',
    account: 'OpenCode',
    category: 'agent-cli',
    bins: ['opencode'],
    accent: 'teal',
    login: ['auth', 'login'],
    models: openCodeModels,
    args: ({ prompt, model }) => ['run', ...(model ? ['--model', model] : []), prompt]
  },
  {
    id: 'amp-cli',
    name: 'Amp',
    account: 'Amp',
    bins: ['amp'],
    accent: 'rose',
    login: ['login'],
    needsFull: true,
    args: ({ prompt }) => ['-x', prompt]
  },
  {
    id: 'auggie-cli',
    name: 'Augment (Auggie)',
    account: 'Augment',
    bins: ['auggie'],
    accent: 'emerald',
    login: ['auth', 'login'],
    args: ({ prompt, model, perm }) => [
      '--print',
      ...(model ? ['--model', model] : []),
      ...(has(perm, 'bypassPermissions') ? [] : ['--tools', has(perm, 'acceptEdits') ? 'read,edit,write' : 'read']),
      prompt
    ]
  },
  {
    id: 'continue-cli',
    name: 'Continue',
    account: 'Continue',
    category: 'agent-cli',
    bins: ['cn'],
    accent: 'amber',
    login: ['login'],
    args: ({ prompt, perm }) => ['-p', prompt, '--silent', ...(has(perm, 'bypassPermissions') ? ['--auto'] : ['--readonly'])]
  },
  {
    id: 'goose-cli',
    name: 'Goose',
    account: 'Goose',
    category: 'agent-cli',
    bins: ['goose'],
    accent: 'amber',
    login: ['configure'],
    needsFull: true,
    args: ({ prompt }) => ['run', '--no-session', '-t', prompt]
  },
  {
    id: 'crush-cli',
    name: 'Crush',
    account: 'Crush',
    category: 'agent-cli',
    bins: ['crush'],
    accent: 'pink',
    login: [],
    needsFull: true,
    args: ({ prompt }) => ['run', '-q', prompt]
  },
  {
    id: 'droid-cli',
    name: 'Factory Droid',
    account: 'Factory',
    bins: ['droid'],
    accent: 'orange',
    login: [],
    args: ({ prompt, perm }) => [
      'exec',
      ...(has(perm, 'bypassPermissions') ? ['--auto', 'high'] : has(perm, 'acceptEdits') ? ['--auto', 'low'] : []),
      prompt
    ]
  },
  {
    id: 'kiro-cli',
    name: 'Kiro / Amazon Q',
    account: 'AWS',
    bins: ['kiro-cli', 'q'],
    accent: 'purple',
    login: ['login'],
    // `q` adı başka programlarda da var; gerçekten AWS aracı mı diye bak.
    verify: async (bin) => /kiro|amazon|\bq \d/i.test((await runCli(bin, ['--version'], { timeout: 4000 })).stdout),
    args: ({ prompt, perm }) => ['chat', '--no-interactive', ...(has(perm, 'bypassPermissions') ? ['--trust-all-tools'] : []), prompt]
  }
];

export const EFFORT_LABELS = {
  none: 'Kapalı',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra',
  max: 'Max',
  ultra: 'Ultra',
  persistent: 'Persistent'
};
