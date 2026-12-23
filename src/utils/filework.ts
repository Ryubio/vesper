// "Projemi düzelt" gibi, sohbetin değil dosyalara erişebilen bir AI'ın yapabileceği istekleri tanır.
const TARGET =
  /projem|projey[ie]|projede|klasör(üm|ü|de)|dosya(yı|ya|da|mı|m[ıi]n|lar|s[ıi]n)|kodlar(ı|ım)|kodum|kod taban|uygulamam|uygulamay|sitem[ie]?\b|sitey|repo(y|m|da)|kendini|vesper|\b[\w-]+\.(tsx?|jsx?|m?js|py|html?|css|json|md|go|rs|java|cs|gd|php|sql)\b|\b(my|the|this) (project|app|code(base)?|folder|files?|repo|website)\b|\byourself\b/;
const ACTION =
  /düzelt|geliştir|değiştir|güncelle|düzenle|ekle|sil\b|siler|kaldır|taşı|güzelleştir|iyileştir|tara\b|tarar|incele|kur\b|kurar|kaydet|çalıştır|\b(fix|edit|update|improve|change|rename|refactor|delete|remove|add|review|scan|run)\b/;
const ADVICE = /nasıl|nedir|neden|öner(i|ir|e)|fikir|\bhow\b|\bwhy\b|what (is|are)|suggest|idea/;
const GO_AHEAD = /^(devam|istediğini yap|sen (yap|hallet)|hallet|yap(ar mısın)?\b|uygula|başla|tamam|continue|go ahead|do it)/;

const matches = (text: string) => {
  const s = text.toLocaleLowerCase('tr');
  return TARGET.test(s) && ACTION.test(s) && !ADVICE.test(s);
};

export function wantsFileWork(prompt: string, earlier: string[] = []): boolean {
  const s = prompt.trim();
  if (s.length < 3) return false;
  return matches(s) || (GO_AHEAD.test(s.toLocaleLowerCase('tr')) && earlier.slice(-3).some(matches));
}
