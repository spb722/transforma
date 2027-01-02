// What we change in the written steps of the exercise dataset, in every language it has.
// scripts/build-instructions.mjs applies it to the language packs; step-fixes.test.js checks the
// packs and the English steps in exercises-data.js. Not part of the page. Same file in the app.

// Sentences that only say "repeat as often as you want". One that also says "then switch sides" stays.
const FILLER = new Set([
  // en
  'Repeat for the desired number of repetitions.',
  'Repeat for the recommended amount of repetitions.',
  'Repeat for the desired duration or number of repetitions.',
  'Continue for the desired number of repetitions.',
  'Continue for the desired duration or number of repetitions.',
  'Perform the movement for the desired number of repetitions.',
  // es
  'Repite el número de repeticiones deseado.',
  'Repite el número de repeticiones recomendado.',
  'Repite durante la duración o el número de repeticiones deseado.',
  'Continúa durante el número de repeticiones deseado.',
  'Continúa durante el tiempo o el número de repeticiones deseado.',
  'Realiza el movimiento el número de repeticiones deseado.',
  // fr
  'Répète le nombre de répétitions souhaité.',
  'Répète le nombre de répétitions recommandé.',
  'Répète pendant la durée souhaitée ou le nombre de répétitions souhaité.',
  'Continue pour le nombre de répétitions souhaité.',
  'Continue pendant la durée ou le nombre de répétitions souhaité.',
  'Effectue le mouvement pour le nombre de répétitions souhaité.',
  // it
  'Ripetere per il numero di ripetizioni desiderato.',
  'Ripeti per il numero desiderato di ripetizioni.',
  'Ripeti per il numero consigliato di ripetizioni.',
  'Ripetere per la durata o il numero di ripetizioni desiderato.',
  'Continuare per il numero di ripetizioni desiderato.',
  'Continua per il numero desiderato di ripetizioni.',
  'Continuare per la durata o il numero di ripetizioni desiderati.',
  'Continua per la durata o il numero di ripetizioni desiderate.',
  'Esegui il movimento per il numero desiderato di ripetizioni.',
  // tr
  'İstenilen sayıda tekrar için tekrarlayın.',
  'Önerilen tekrar sayısı kadar tekrarlayın.',
  'İstenilen süre veya tekrar sayısı kadar tekrarlayın.',
  'İstenilen tekrar sayısı kadar devam edin.',
  'İstenilen süre veya tekrar sayısı kadar devam edin.',
  'Hareketi istenilen tekrar sayısı kadar gerçekleştirin.',
  // ru
  'Повторите необходимое количество повторений.',
  'Повторите рекомендованное количество повторений.',
  'Повторяйте желаемую продолжительность или количество повторений.',
  'Продолжайте необходимое количество повторений.',
  'Продолжайте желаемую продолжительность или количество повторений.',
  'Выполните движение необходимое количество повторений.',
  // zh
  '重复所需的重复次数。',
  '重复建议的重复次数。',
  '重复所需的持续时间或重复次数。',
  '继续进行所需的重复次数。',
  '继续所需的持续时间或重复次数。',
  '执行所需的重复运动次数。',
  // hi
  'दोहराव की वांछित संख्या के लिए दोहराएँ।',
  'दोहराव की अनुशंसित मात्रा के लिए दोहराएँ।',
  'वांछित अवधि या दोहराव की संख्या के लिए दोहराएँ।',
  'दोहराव की वांछित संख्या के लिए जारी रखें।',
  'वांछित अवधि या दोहराव की संख्या तक जारी रखें।',
  'दोहराव की वांछित संख्या के लिए आंदोलन करें।',
  // pl
  'Powtórz zalecaną liczbę powtórzeń.',
  'Powtórz zadaną liczbę powtórzeń.',
  'Powtórz zalecaną liczbę razy.',
  'Powtórz odpowiednią liczbę razy.',
  'Powtórz zgodnie z żądaną liczbą powtórzeń.',
  'Powtórz zgodnie z zaplanowaną liczbą powtórzeń.',
  'Powtórz przez zalecany czas lub liczbę powtórzeń.',
  'Kontynuuj przez zalecaną liczbę powtórzeń.',
  'Kontynuuj przez zadaną liczbę powtórzeń.',
  'Kontynuuj przez wybrany czas lub liczbę powtórzeń.',
  'Kontynuuj przez zadany czas lub liczbę powtórzeń.',
  'Wykonaj ruch przez zalecaną liczbę powtórzeń.',
  // ko
  '원하는 반복 횟수만큼 반복합니다.',
  '원하는 횟수만큼 반복합니다.',
  '원하는 반복 횟수만큼 반복하세요.',
  '원하는 횟수만큼 반복한다.',
  '원하는 반복 횟수만큼 반복하십시오.',
  '원하는 반복 횟수까지 반복합니다.',
  '원하는 횟수만큼 반복하세요.',
  '권장되는 횟수만큼 반복합니다.',
  '권장 반복 횟수만큼 반복합니다.',
  '권장 횟수만큼 반복합니다.',
  '원하는 시간 또는 횟수만큼 반복합니다.',
  '원하는 횟수만큼 계속 반복합니다.',
  '원하는 반복 횟수만큼 계속합니다.',
  '원하는 횟수만큼 계속합니다.',
  '원하는 시간 동안 또는 원하는 횟수만큼 계속합니다.',
  '원하는 기간이나 횟수만큼 계속합니다.',
  '원하는 시간이나 반복 횟수까지 계속합니다.',
  '원하는 횟수만큼 동작을 수행합니다.'
])

// { exercise: { step (from 1, as the dataset numbers them): new text, or null to leave it out } }
// 0016 told people to bend their legs with straight knees. 0025 and 0085 said something else than
// their 3D lesson: bench press elbows and where the bar is held, and a Romanian deadlift that ended
// with the bar lowered although it starts and ends standing.
const endsStanding = { 8: null }
const FIXES = {
  en: {
    '0016': { 3: 'Bend your knees and pull your heels towards your glutes.' },
    '0025': {
      3: 'Lift the barbell off the rack and hold it directly above your shoulders with your arms fully extended.',
      4: 'Lower the barbell slowly to your chest, with your elbows about 60° out from your body.'
    },
    '0085': endsStanding
  },
  es: {
    '0016': { 3: 'Flexiona las rodillas y lleva los talones hacia los glúteos.' },
    '0025': {
      3: 'Levanta la barra del soporte y sostenla directamente por encima de los hombros con los brazos completamente extendidos.',
      4: 'Baja la barra lentamente hacia el pecho, con los codos a unos 60° del cuerpo.'
    },
    '0085': endsStanding
  },
  fr: {
    '0016': { 3: 'Plie les genoux et ramène tes talons vers tes fessiers.' },
    '0025': {
      3: 'Soulève la barre du rack et maintiens-la directement au-dessus de tes épaules, les bras complètement tendus.',
      4: 'Abaisse lentement la barre vers ta poitrine, les coudes à environ 60° du corps.'
    },
    '0085': endsStanding
  },
  it: {
    '0016': { 3: 'Piega le ginocchia e porta i talloni verso i glutei.' },
    '0025': {
      3: 'Solleva il bilanciere dal rack e tienilo direttamente sopra le spalle con le braccia completamente distese.',
      4: 'Abbassa lentamente il bilanciere verso il petto, con i gomiti a circa 60° dal corpo.'
    },
    '0085': endsStanding
  },
  tr: {
    '0016': { 3: 'Dizlerinizi bükün ve topuklarınızı kalçanıza doğru çekin.' },
    '0025': {
      3: 'Halteri raftan kaldırın ve kollarınız tamamen uzatılmış halde doğrudan omuzlarınızın üzerinde tutun.',
      4: 'Dirsekleriniz gövdenizden yaklaşık 60° açıkken halteri yavaşça göğsünüze doğru indirin.'
    },
    '0085': endsStanding
  },
  ru: {
    '0016': { 3: 'Согните колени и подтяните пятки к ягодицам.' },
    '0025': {
      3: 'Снимите штангу со стойки и держите ее прямо над плечами, полностью вытянув руки.',
      4: 'Медленно опустите штангу к груди, держа локти примерно на 60° от тела.'
    },
    '0085': endsStanding
  },
  zh: {
    '0016': { 3: '弯曲膝盖，将脚后跟拉向臀部。' },
    '0025': {
      3: '将杠铃从架子上提起，并将其保持在肩部正上方，双臂完全伸展。',
      4: '将杠铃慢慢降低到胸部，手肘与身体约成 60°。'
    },
    '0085': endsStanding
  },
  hi: {
    '0016': { 3: 'अपने घुटनों को मोड़ें और अपनी एड़ियों को अपने ग्लूट्स की ओर खींचें।' },
    '0025': {
      3: 'बारबेल को रैक से उठाएं और अपनी बाहों को पूरी तरह फैलाकर सीधे अपने कंधों के ऊपर पकड़ें।',
      4: 'अपनी कोहनियों को शरीर से करीब 60° पर रखते हुए बारबेल को धीरे-धीरे अपनी छाती की ओर नीचे लाएँ।'
    },
    '0085': endsStanding
  },
  pl: {
    '0016': { 3: 'Ugnij kolana i przyciągnij pięty do pośladków.' },
    '0025': {
      3: 'Zdejmij sztangę ze stojaka i utrzymuj ją bezpośrednio nad barkami przy w pełni wyprostowanych rękach.',
      4: 'Powoli opuszczaj sztangę w kierunku klatki piersiowej, z łokciami około 60° od tułowia.'
    },
    '0085': endsStanding
  },
  // Korean splits the first step of the bench press in two.
  ko: {
    '0016': { 3: '무릎을 구부려 발뒤꿈치를 둔부 쪽으로 당깁니다.' },
    '0025': {
      4: '바벨을 랙에서 들어 어깨 바로 위에서 팔을 완전히 뻗은 상태로 잡습니다.',
      5: '팔꿈치를 몸에서 약 60° 벌린 상태로 천천히 바벨을 가슴 쪽으로 내립니다.'
    },
    '0085': endsStanding
  }
}

export const fixSteps = (lang, id, steps) => steps
  .map((step, i) => {
    const fixed = FIXES[lang]?.[id]?.[i + 1]
    if (fixed !== undefined) return fixed
    // The sentence can also stand at the end of a longer step.
    const sentences = step.split(/(?<=[.。।])\s*/), kept = sentences.filter(s => !FILLER.has(s))
    return kept.length < sentences.length ? kept.join(' ') : step
  })
  .filter(Boolean)
