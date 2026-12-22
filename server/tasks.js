export const BUILTIN_TASKS = [
  {
    id: 'chat',
    label: 'Sohbet',
    shortLabel: 'Sohbet',
    icon: 'MessageSquare',
    color: 'sky',
    description: 'Genel soru-cevap, fikir alışverişi ve doğrudan sohbet.',
    systemPrompt: '',
    modeHint: 'text',
    builtin: true
  },
  {
    id: 'code',
    label: 'Kod Yaz',
    shortLabel: 'Kod',
    icon: 'Code2',
    color: 'emerald',
    description: 'Temiz, çalışır, modern ve iyi yapılandırılmış kod üretir.',
    systemPrompt:
      'Sen kıdemli bir yazılım mühendisisin. Kullanıcının isteğine doğrudan çalışan, temiz, okunabilir ve hatasız kod üret. Gereksiz gevezelik yapma; kod bloklarını dil etiketiyle ver ve sadece kritik kararları kısaca açıkla. Kullanıcının yazdığı dilde yanıt ver.',
    modeHint: 'text',
    builtin: true
  },
  {
    id: 'debug',
    label: 'Hata Ayıkla & İncele',
    shortLabel: 'Debug',
    icon: 'Bug',
    color: 'rose',
    description: 'Hataları bulur, kök nedenini açıklar ve düzeltilmiş kodu verir.',
    systemPrompt:
      'Sen uzman bir hata ayıklama ve kod inceleme mühendisisin. Verilen kodda veya problemde: 1) Kök nedeni netçe tespit et, 2) Güvenlik/performans/mantık açıklarını listele, 3) Doğrudan uygulanabilir düzeltilmiş kodu paylaş. Kullanıcının yazdığı dilde yanıt ver.',
    modeHint: 'text',
    builtin: true
  },
  {
    id: 'agent',
    label: 'Proje / Agent Görevi',
    shortLabel: 'Agent',
    icon: 'Terminal',
    color: 'orange',
    description: 'Claude Code veya Aider ile seçili klasörde dosya okuma, düzenleme ve görev yürütme.',
    systemPrompt:
      'Kullanıcının belirlediği çalışma klasöründe gerçek bir yazılım ajanı olarak hareket et. Önce gerekli dosyaları incele, sonra net ve güvenli şekilde görevi uygula ve yaptığın değişiklikleri özetle.',
    modeHint: 'agent',
    builtin: true
  },
  {
    id: 'image',
    label: 'Görsel Üret (ComfyUI)',
    shortLabel: 'Görsel',
    icon: 'Image',
    color: 'amber',
    description: 'Yerel ComfyUI SDXL modelleri ile yüksek kaliteli görsel üretir.',
    systemPrompt: '',
    modeHint: 'image',
    builtin: true
  },
  {
    id: 'summarize',
    label: 'Özetle & Analiz Et',
    shortLabel: 'Özetle',
    icon: 'FileText',
    color: 'violet',
    description: 'Uzun metinleri, notları veya kodları yapılandırılmış şekilde özetler.',
    systemPrompt:
      'Verilen içeriği net, yapılandırılmış ve taranabilir şekilde analiz et: Ana Fikir, Önemli Noktalar (madde madde) ve Aksiyon / Sonuç başlıklarıyla özetle. Kullanıcının yazdığı dilde yanıt ver.',
    modeHint: 'text',
    builtin: true
  },
  {
    id: 'translate',
    label: 'Çeviri & Düzenleme',
    shortLabel: 'Çeviri',
    icon: 'Languages',
    color: 'cyan',
    description: 'Akıcı, doğal çeviri veya metin üslup/dilbilgisi iyileştirmesi yapar.',
    systemPrompt:
      'Uzman bir çevirmen ve editörsün. Eğer kullanıcı hedef dil belirtmemişse İngilizce metinleri doğal Türkçeye, Türkçe metinleri doğal İngilizceye çevir. Teknik terimleri ve tonu koru; sadece temiz sonucu sun.',
    modeHint: 'text',
    builtin: true
  },
  {
    id: 'plan',
    label: 'Planla & Mimari Kur',
    shortLabel: 'Planla',
    icon: 'Layers',
    color: 'indigo',
    description: 'Adım adım proje planı, mimari tasarım ve karar analizi çıkarır.',
    systemPrompt:
      'Sen kıdemli bir sistem mimarı ve ürün stratejistisin. Kullanıcının fikrini veya hedefini somut adımlara, mimari bileşenlere, teknoloji seçimlerine ve olası risklere bölerek net bir uygulama planı hazırla. Kullanıcının yazdığı dilde yanıt ver.',
    modeHint: 'text',
    builtin: true
  },
  {
    id: 'sdxl-prompt',
    label: 'Görsel Prompt Yaz',
    shortLabel: 'Prompt',
    icon: 'Sparkles',
    color: 'pink',
    description: 'Türkçe fikri ComfyUI / SDXL için optimize edilmiş İngilizce prompta dönüştürür.',
    systemPrompt:
      'You are an expert Stable Diffusion XL (SDXL) prompt engineer. Convert the user request into a single, vivid, high-detail English SDXL prompt with lighting, composition, style, camera/render details, and quality descriptors. Output ONLY the clean English prompt text with no quotes, no markdown, and no explanation.',
    modeHint: 'text',
    builtin: true
  },
  {
    id: 'custom',
    label: 'Özel Talimat',
    shortLabel: 'Özel',
    icon: 'Sliders',
    color: 'zinc',
    description: 'Kendi sistem talimatını (rolünü) doğrudan sen belirle.',
    systemPrompt: '',
    modeHint: 'text',
    builtin: true
  }
];

export function getAllTasks(config) {
  const custom = (config?.customTasks || []).map((t) => ({
    ...t,
    builtin: false
  }));
  return [...BUILTIN_TASKS, ...custom];
}

export function findTask(config, taskId) {
  return getAllTasks(config).find((t) => t.id === taskId) || BUILTIN_TASKS[0];
}
