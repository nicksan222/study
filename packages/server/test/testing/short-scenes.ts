import { z } from 'zod';

import { scenePresets, sceneSchema } from '../../src/shorts/scenes/support/scenes.ts';
import type { Scene, SceneName } from '../../src/shorts/scenes/support/scenes.ts';

type Examples = { [Name in SceneName]: Omit<Extract<Scene, { scene: Name }>, 'scene'> };

const english: Examples = {
  big_question: {
    say: 'Why does the sky turn red only at sunset?',
    question: 'Why is the sky red at sunset?',
    symbol: 'sun'
  },
  bold_claim: {
    say: 'You remember more by closing the book than by reading it again.',
    claim: 'Close the book to remember it'
  },
  surprising_number: {
    say: 'Your heart beats about a hundred thousand times every single day.',
    number: '100,000',
    meaning: 'heartbeats in a single day',
    symbol: 'heart'
  },
  common_myth: {
    say: 'You have heard that we only use ten percent of our brain. We use all of it.',
    myth: 'We only use 10% of our brain',
    truth: 'Every part is busy, even while you sleep'
  },
  illustration: {
    say: 'This is a mitochondrion’s job: turning food into power the cell can spend.',
    symbol: 'lightning',
    name: 'Mitochondria',
    note: 'They turn food into energy the cell can spend'
  },
  teacher: {
    say: 'Think of a cell membrane as a door with a very picky guard.',
    title: 'The picky door',
    point: 'The membrane decides what enters the cell and what leaves it',
    symbol: 'door'
  },
  puzzled_student: {
    say: 'Hang on. If ice is just frozen water, why does it float?',
    thought: 'If ice is just frozen water, why does it float?'
  },
  dialogue: {
    say: 'Two students talk about ice.',
    lines: [
      { speaker: 'first', text: 'Why does ice float?' },
      { speaker: 'second', text: 'Its molecules hold each other further apart' },
      { speaker: 'first', text: 'So it is lighter than the water around it!' }
    ]
  },
  debate: {
    say: 'Was the industrial revolution good for workers? People still disagree.',
    question: 'Did factories make life better?',
    left: 'Wages rose and goods got cheaper',
    right: 'Days were long and cities were filthy'
  },
  surprised_reaction: {
    say: 'Wait. A day on Venus is longer than its year?',
    reaction: 'A day longer than a year?!'
  },
  storyteller: {
    say: 'London, 1928. Fleming comes back from holiday and finds mould in a dish.',
    place: 'London, 1928',
    event: 'Fleming returns from holiday and finds mould killing his bacteria',
    symbol: 'flask'
  },
  expert_quote: {
    say: 'As Newton wrote: if I have seen further, it is by standing on the shoulders of giants.',
    quote: 'If I have seen further, it is by standing on the shoulders of giants',
    source: 'Isaac Newton, 1675'
  },
  definition: {
    say: 'Osmosis is water moving through a membrane towards the saltier side.',
    term: 'Osmosis',
    meaning: 'Water moving through a membrane towards the side with more dissolved in it',
    symbol: 'drop'
  },
  steps: {
    say: 'Here is how a vaccine teaches your body.',
    title: 'How a vaccine works',
    steps: [
      { text: 'A harmless piece of the virus goes in' },
      { text: 'White blood cells learn its shape' },
      { text: 'Memory cells stay on guard' }
    ]
  },
  cause_effect: {
    say: 'Warm air holds more water, so storms drop more rain.',
    cause: 'Warm air holds more water',
    effect: 'Storms drop far more rain',
    cause_symbol: 'thermometer',
    effect_symbol: 'rain'
  },
  before_after: {
    say: 'The printing press changed who could own a book.',
    event: 'The printing press',
    before: 'Monks copied each book by hand for months',
    after: 'A shop printed hundreds in a week'
  },
  parts: {
    say: 'A plant cell has a few parts an animal cell does not.',
    whole: 'Plant cell',
    parts: [
      { name: 'Cell wall', symbol: 'wall' },
      { name: 'Chloroplasts', symbol: 'leaf' },
      { name: 'Vacuole', symbol: 'drop' },
      { name: 'Nucleus', symbol: 'atom' }
    ]
  },
  analogy: {
    say: 'Voltage is like water pressure in a pipe.',
    unfamiliar: 'Voltage',
    familiar: 'Water pressure',
    why: 'More push at one end makes more flow through the same pipe',
    unfamiliar_symbol: 'lightning',
    familiar_symbol: 'pipe'
  },
  cycle: {
    say: 'Water never stops travelling.',
    title: 'The water cycle',
    stages: [
      { name: 'Evaporation' },
      { name: 'Condensation' },
      { name: 'Rain' },
      { name: 'Rivers' }
    ]
  },
  decision: {
    say: 'Is the noun something you can count? That decides the word.',
    question: 'Can you count it?',
    options: [
      { answer: 'Yes', result: 'Use “many”: many books' },
      { answer: 'No', result: 'Use “much”: much water' }
    ]
  },
  spectrum: {
    say: 'Acids sit on the left, bases on the right.',
    left: 'Acid',
    right: 'Base',
    marks: [
      { name: 'Lemon', at: 14 },
      { name: 'Water', at: 50 },
      { name: 'Bleach', at: 90 }
    ]
  },
  layers: {
    say: 'Dig down from your feet and you cross four layers.',
    title: 'Inside the Earth',
    layers: [
      { name: 'Crust', note: 'Thin, solid rock' },
      { name: 'Mantle', note: 'Hot rock that slowly flows' },
      { name: 'Outer core', note: 'Liquid iron' },
      { name: 'Inner core', note: 'Solid iron' }
    ]
  },
  venn: {
    say: 'Bats and birds share more than you would think.',
    left: 'Bats',
    right: 'Birds',
    only_left: 'Fur, live young',
    both: 'Wings, warm blood',
    only_right: 'Feathers, eggs'
  },
  key_points: {
    say: 'Rome did not fall for just one reason.',
    title: 'Why Rome fell',
    points: [
      { text: 'Money lost its value', symbol: 'coins' },
      { text: 'Armies fought each other', symbol: 'sword' },
      { text: 'The borders were too long', symbol: 'map' }
    ]
  },
  checklist: {
    say: 'Some study habits work. Some only feel like work.',
    title: 'What helps memory',
    items: [
      { text: 'Testing yourself', good: true },
      { text: 'Spreading sessions out', good: true },
      { text: 'Highlighting everything', good: false },
      { text: 'Rereading the night before', good: false }
    ]
  },
  groups: {
    say: 'Every rock belongs to one of three families.',
    title: 'Three families of rock',
    groups: [
      { name: 'Igneous', members: ['Granite', 'Basalt'] },
      { name: 'Sedimentary', members: ['Limestone', 'Sandstone', 'Chalk'] },
      { name: 'Metamorphic', members: ['Marble', 'Slate'] }
    ]
  },
  tree: {
    say: 'Animals with a backbone split into familiar groups.',
    root: 'Vertebrates',
    branches: [
      { name: 'Mammals', children: ['Whale', 'Bat'] },
      { name: 'Birds', children: ['Owl', 'Penguin'] },
      { name: 'Reptiles', children: ['Snake', 'Turtle'] }
    ]
  },
  timeline: {
    say: 'France changed completely in fifteen years.',
    title: 'The French Revolution',
    events: [
      { when: '1789', what: 'The Bastille is stormed' },
      { when: '1793', what: 'The king is executed' },
      { when: '1799', what: 'Napoleon takes power' },
      { when: '1804', what: 'He crowns himself emperor' }
    ]
  },
  vocabulary: {
    say: 'Four Spanish words for the kitchen.',
    title: 'In the kitchen',
    words: [
      { word: 'la cuchara', meaning: 'spoon' },
      { word: 'el cuchillo', meaning: 'knife' },
      { word: 'el tenedor', meaning: 'fork' },
      { word: 'la olla', meaning: 'pot' }
    ]
  },
  matrix: {
    say: 'Sort tasks by how urgent and how important they are.',
    columns: ['Urgent', 'Not urgent'],
    rows: ['Important', 'Not important'],
    cells: ['Do it now', 'Plan a day for it', 'Hand it to someone', 'Drop it']
  },
  code: {
    say: 'The base case is what stops the function from calling itself for ever.',
    title: 'A function that calls itself',
    lines: ['def factorial(n):', '  if n == 0:', '    return 1', '  return n * factorial(n - 1)'],
    highlight: 2
  },
  side_by_side: {
    say: 'Mitosis and meiosis sound alike, but do different jobs.',
    left: 'Mitosis',
    right: 'Meiosis',
    points: [
      { left: 'Two cells', right: 'Four cells' },
      { left: 'Identical copies', right: 'All different' },
      { left: 'Growth and repair', right: 'Eggs and sperm' }
    ]
  },
  table: {
    say: 'Three states of matter, side by side.',
    title: 'States of matter',
    columns: ['State', 'Shape', 'Volume'],
    rows: [
      { cells: ['Solid', 'Fixed', 'Fixed'] },
      { cells: ['Liquid', 'Changes', 'Fixed'] },
      { cells: ['Gas', 'Changes', 'Changes'] }
    ]
  },
  bars: {
    say: 'Asia is home to more people than all the others together.',
    title: 'People per continent',
    unit: 'billion',
    bars: [
      { name: 'Asia', value: 4.8 },
      { name: 'Africa', value: 1.5 },
      { name: 'Europe', value: 0.7 },
      { name: 'Oceania', value: 0.05 }
    ]
  },
  percentage: {
    say: 'Seventy-one percent of the Earth is covered in water.',
    percent: 71,
    what: 'of the Earth is covered in water'
  },
  shares: {
    say: 'The air you breathe is mostly not oxygen.',
    title: 'What air is made of',
    shares: [
      { name: 'Nitrogen', percent: 78 },
      { name: 'Oxygen', percent: 21 },
      { name: 'Other gases', percent: 1 }
    ]
  },
  line_chart: {
    say: 'Without review, most of a lesson is gone within a week.',
    title: 'What you still remember',
    points: [
      { label: 'Day 0', value: 100 },
      { label: 'Day 1', value: 45 },
      { label: 'Day 2', value: 32 },
      { label: 'Day 4', value: 26 },
      { label: 'Day 7', value: 22 }
    ],
    note: 'Half is gone after one night'
  },
  formula: {
    say: 'Force is mass times acceleration.',
    formula: 'F = m × a',
    parts: [
      { letter: 'F', meaning: 'force, in newtons' },
      { letter: 'm', meaning: 'mass, in kilograms' },
      { letter: 'a', meaning: 'acceleration' }
    ]
  },
  worked_example: {
    say: 'Let us solve one together.',
    problem: 'A 2 kg ball speeds up by 3 m/s². What force pushes it?',
    steps: [{ work: 'F = m × a' }, { work: 'F = 2 × 3' }],
    answer: '6 newtons'
  },
  full_picture: {
    say: 'This is what a leaf looks like up close.',
    picture: 1,
    title: 'A leaf, up close'
  },
  picture_detail: {
    say: 'Look here. That small gap is a stoma: it lets air in.',
    picture: 1,
    x: 70,
    y: 35,
    label: 'A stoma lets air in'
  },
  two_pictures: {
    say: 'On top, the healthy leaf. Below, the same leaf kept in the dark.',
    first: 1,
    second: 2,
    first_label: 'With light',
    second_label: 'Without light'
  },
  picture_notes: {
    say: 'Three things to notice in this picture.',
    picture: 2,
    notes: [
      { text: 'The veins carry water' },
      { text: 'The green is chlorophyll' },
      { text: 'The waxy skin stops it drying out' }
    ]
  },
  quick_quiz: {
    say: 'What does a plant take from the air to make sugar?',
    question: 'What does a plant take from the air to make sugar?',
    options: ['Oxygen', 'Carbon dioxide', 'Nitrogen'],
    answer: 2
  },
  memory_trick: {
    say: 'Remember the colours of the rainbow with a name: Roy G. Biv.',
    phrase: 'Roy G. Biv',
    letters: [
      { letter: 'R', stands_for: 'Red' },
      { letter: 'O', stands_for: 'Orange' },
      { letter: 'Y', stands_for: 'Yellow' },
      { letter: 'G', stands_for: 'Green' },
      { letter: 'B', stands_for: 'Blue' },
      { letter: 'I', stands_for: 'Indigo' },
      { letter: 'V', stands_for: 'Violet' }
    ]
  },
  takeaway: {
    say: 'So: test yourself first, and reread after.',
    takeaway: 'Test yourself first, reread after',
    symbol: 'brain'
  }
};

const italian: Examples = {
  big_question: {
    say: 'Perché il cielo diventa rosso proprio al tramonto?',
    question: 'Perché al tramonto il cielo è rosso?',
    symbol: 'sun'
  },
  bold_claim: {
    say: 'Ricordi di più chiudendo il libro che rileggendolo.',
    claim: 'Per ricordare, chiudi il libro'
  },
  surprising_number: {
    say: 'Il tuo cuore batte circa centomila volte ogni giorno.',
    number: '100.000',
    meaning: 'battiti del cuore in un solo giorno',
    symbol: 'heart'
  },
  common_myth: {
    say: 'Si dice che usiamo solo il dieci per cento del cervello. Lo usiamo tutto.',
    myth: 'Usiamo solo il 10% del cervello',
    truth: 'Ogni parte lavora, anche mentre dormi'
  },
  illustration: {
    say: 'Il lavoro dei mitocondri è trasformare il cibo in energia.',
    symbol: 'lightning',
    name: 'Mitocondri',
    note: 'Trasformano il cibo in energia che la cellula può usare'
  },
  teacher: {
    say: 'Pensa alla membrana come a una porta con un guardiano molto severo.',
    title: 'La porta difficile',
    point: 'La membrana decide che cosa entra nella cellula e che cosa esce',
    symbol: 'door'
  },
  puzzled_student: {
    say: 'Aspetta. Se il ghiaccio è solo acqua, perché galleggia?',
    thought: 'Se il ghiaccio è solo acqua, perché galleggia?'
  },
  dialogue: {
    say: 'Due studenti parlano del ghiaccio.',
    lines: [
      { speaker: 'first', text: 'Perché il ghiaccio galleggia?' },
      { speaker: 'second', text: 'Le sue molecole stanno più lontane tra loro' },
      { speaker: 'first', text: 'Quindi è più leggero dell’acqua intorno!' }
    ]
  },
  debate: {
    say: 'La rivoluzione industriale fu un bene per gli operai? Se ne discute ancora.',
    question: 'Le fabbriche migliorarono la vita?',
    left: 'I salari salirono e le merci costarono meno',
    right: 'Turni infiniti e città sporche'
  },
  surprised_reaction: {
    say: 'Aspetta. Su Venere un giorno dura più di un anno?',
    reaction: 'Un giorno più lungo di un anno?!'
  },
  storyteller: {
    say: 'Londra, 1928. Fleming torna dalle vacanze e trova della muffa.',
    place: 'Londra, 1928',
    event: 'Fleming torna dalle vacanze e trova una muffa che uccide i batteri',
    symbol: 'flask'
  },
  expert_quote: {
    say: 'Come scrisse Galileo: la matematica è l’alfabeto della natura.',
    quote: 'Il libro della natura è scritto in lingua matematica',
    source: 'Galileo Galilei, 1623'
  },
  definition: {
    say: 'L’osmosi è l’acqua che attraversa una membrana verso il lato più salato.',
    term: 'Osmosi',
    meaning: 'L’acqua che attraversa una membrana verso il lato più concentrato',
    symbol: 'drop'
  },
  steps: {
    say: 'Ecco come un vaccino istruisce il corpo.',
    title: 'Come funziona un vaccino',
    steps: [
      { text: 'Entra un pezzo innocuo del virus' },
      { text: 'I globuli bianchi ne imparano la forma' },
      { text: 'Le cellule di memoria restano di guardia' }
    ]
  },
  cause_effect: {
    say: 'L’aria calda trattiene più acqua, e i temporali scaricano più pioggia.',
    cause: 'L’aria calda trattiene più acqua',
    effect: 'I temporali scaricano molta più pioggia',
    cause_symbol: 'thermometer',
    effect_symbol: 'rain'
  },
  before_after: {
    say: 'La stampa cambiò chi poteva possedere un libro.',
    event: 'La stampa a caratteri mobili',
    before: 'I monaci copiavano ogni libro a mano per mesi',
    after: 'Una bottega ne stampava centinaia in poco tempo'
  },
  parts: {
    say: 'La cellula vegetale ha parti che quella animale non ha.',
    whole: 'Cellula vegetale',
    parts: [
      { name: 'Parete cellulare', symbol: 'wall' },
      { name: 'Cloroplasti', symbol: 'leaf' },
      { name: 'Vacuolo', symbol: 'drop' },
      { name: 'Nucleo', symbol: 'atom' }
    ]
  },
  analogy: {
    say: 'La tensione è come la pressione dell’acqua in un tubo.',
    unfamiliar: 'Tensione elettrica',
    familiar: 'Pressione dell’acqua',
    why: 'Più spinta da una parte fa scorrere di più nello stesso tubo',
    unfamiliar_symbol: 'lightning',
    familiar_symbol: 'pipe'
  },
  cycle: {
    say: 'L’acqua non smette mai di viaggiare.',
    title: 'Il ciclo dell’acqua',
    stages: [
      { name: 'Evaporazione' },
      { name: 'Condensazione' },
      { name: 'Precipitazioni' },
      { name: 'Fiumi e mari' }
    ]
  },
  decision: {
    say: 'Il verbo indica movimento? Da questo dipende l’ausiliare.',
    question: 'Il verbo indica movimento?',
    options: [
      { answer: 'Sì', result: 'Quasi sempre “essere”: sono andato' },
      { answer: 'No', result: 'Quasi sempre “avere”: ho letto' }
    ]
  },
  spectrum: {
    say: 'Gli acidi stanno a sinistra, le basi a destra.',
    left: 'Acido',
    right: 'Basico',
    marks: [
      { name: 'Limone', at: 14 },
      { name: 'Acqua', at: 50 },
      { name: 'Candeggina', at: 90 }
    ]
  },
  layers: {
    say: 'Scavando sotto i piedi si attraversano quattro strati.',
    title: 'Dentro la Terra',
    layers: [
      { name: 'Crosta', note: 'Roccia sottile e solida' },
      { name: 'Mantello', note: 'Roccia calda che si muove' },
      { name: 'Nucleo esterno', note: 'Ferro liquido' },
      { name: 'Nucleo interno', note: 'Ferro solido' }
    ]
  },
  venn: {
    say: 'Pipistrelli e uccelli hanno più cose in comune di quanto pensi.',
    left: 'Pipistrelli',
    right: 'Uccelli',
    only_left: 'Pelo, piccoli vivi',
    both: 'Ali, sangue caldo',
    only_right: 'Piume, uova'
  },
  key_points: {
    say: 'Roma non cadde per un solo motivo.',
    title: 'Perché cadde Roma',
    points: [
      { text: 'La moneta perse valore', symbol: 'coins' },
      { text: 'Gli eserciti si combattevano', symbol: 'sword' },
      { text: 'I confini erano troppo lunghi', symbol: 'map' }
    ]
  },
  checklist: {
    say: 'Alcune abitudini funzionano. Altre sembrano solo fatica.',
    title: 'Che cosa aiuta la memoria',
    items: [
      { text: 'Interrogarsi da soli', good: true },
      { text: 'Distribuire le sessioni', good: true },
      { text: 'Evidenziare tutto', good: false },
      { text: 'Rileggere la sera prima', good: false }
    ]
  },
  groups: {
    say: 'Ogni roccia appartiene a una di tre famiglie.',
    title: 'Tre famiglie di rocce',
    groups: [
      { name: 'Magmatiche', members: ['Granito', 'Basalto'] },
      { name: 'Sedimentarie', members: ['Calcare', 'Arenaria', 'Gesso'] },
      { name: 'Metamorfiche', members: ['Marmo', 'Ardesia'] }
    ]
  },
  tree: {
    say: 'Gli animali con la colonna vertebrale si dividono in gruppi noti.',
    root: 'Vertebrati',
    branches: [
      { name: 'Mammiferi', children: ['Balena', 'Pipistrello'] },
      { name: 'Uccelli', children: ['Gufo', 'Pinguino'] },
      { name: 'Rettili', children: ['Serpente', 'Tartaruga'] }
    ]
  },
  timeline: {
    say: 'In quindici anni la Francia cambiò del tutto.',
    title: 'La Rivoluzione francese',
    events: [
      { when: '1789', what: 'La presa della Bastiglia' },
      { when: '1793', what: 'Il re viene giustiziato' },
      { when: '1799', what: 'Napoleone prende il potere' },
      { when: '1804', what: 'Si incorona imperatore' }
    ]
  },
  vocabulary: {
    say: 'Quattro parole inglesi per la cucina.',
    title: 'In cucina',
    words: [
      { word: 'spoon', meaning: 'cucchiaio' },
      { word: 'knife', meaning: 'coltello' },
      { word: 'fork', meaning: 'forchetta' },
      { word: 'pot', meaning: 'pentola' }
    ]
  },
  matrix: {
    say: 'Ordina gli impegni per urgenza e importanza.',
    columns: ['Urgente', 'Non urgente'],
    rows: ['Importante', 'Non importante'],
    cells: ['Fallo subito', 'Scegli un giorno', 'Affidalo a qualcuno', 'Lascialo perdere']
  },
  code: {
    say: 'Il caso base è ciò che ferma la funzione.',
    title: 'Una funzione che chiama sé stessa',
    lines: ['def fattoriale(n):', '  if n == 0:', '    return 1', '  return n * fattoriale(n - 1)'],
    highlight: 2
  },
  side_by_side: {
    say: 'Mitosi e meiosi si somigliano nel nome, non nel lavoro.',
    left: 'Mitosi',
    right: 'Meiosi',
    points: [
      { left: 'Due cellule', right: 'Quattro cellule' },
      { left: 'Copie identiche', right: 'Tutte diverse' },
      { left: 'Crescita e riparazione', right: 'Ovuli e spermatozoi' }
    ]
  },
  table: {
    say: 'I tre stati della materia a confronto.',
    title: 'Gli stati della materia',
    columns: ['Stato', 'Forma', 'Volume'],
    rows: [
      { cells: ['Solido', 'Propria', 'Proprio'] },
      { cells: ['Liquido', 'Variabile', 'Proprio'] },
      { cells: ['Gas', 'Variabile', 'Variabile'] }
    ]
  },
  bars: {
    say: 'In Asia vivono più persone che in tutti gli altri continenti.',
    title: 'Abitanti per continente',
    unit: 'miliardi',
    bars: [
      { name: 'Asia', value: 4.8 },
      { name: 'Africa', value: 1.5 },
      { name: 'Europa', value: 0.7 },
      { name: 'Oceania', value: 0.05 }
    ]
  },
  percentage: {
    say: 'Il settantuno per cento della Terra è coperto d’acqua.',
    percent: 71,
    what: 'della Terra è coperto d’acqua'
  },
  shares: {
    say: 'L’aria che respiri è fatta soprattutto di azoto.',
    title: 'Di che cosa è fatta l’aria',
    shares: [
      { name: 'Azoto', percent: 78 },
      { name: 'Ossigeno', percent: 21 },
      { name: 'Altri gas', percent: 1 }
    ]
  },
  line_chart: {
    say: 'Senza ripasso, in una settimana la lezione è quasi sparita.',
    title: 'Quanto ricordi ancora',
    points: [
      { label: 'Giorno 0', value: 100 },
      { label: 'Giorno 1', value: 45 },
      { label: 'Giorno 2', value: 32 },
      { label: 'Giorno 4', value: 26 },
      { label: 'Giorno 7', value: 22 }
    ],
    note: 'Metà sparisce in una notte'
  },
  formula: {
    say: 'La forza è massa per accelerazione.',
    formula: 'F = m × a',
    parts: [
      { letter: 'F', meaning: 'forza, in newton' },
      { letter: 'm', meaning: 'massa, in chilogrammi' },
      { letter: 'a', meaning: 'accelerazione' }
    ]
  },
  worked_example: {
    say: 'Risolviamone uno insieme.',
    problem: 'Una palla di 2 kg accelera di 3 m/s². Quale forza la spinge?',
    steps: [{ work: 'F = m × a' }, { work: 'F = 2 × 3' }],
    answer: '6 newton'
  },
  full_picture: {
    say: 'Ecco una foglia vista da vicino.',
    picture: 1,
    title: 'Una foglia da vicino'
  },
  picture_detail: {
    say: 'Guarda qui. Questa piccola apertura è uno stoma: fa entrare l’aria.',
    picture: 1,
    x: 70,
    y: 35,
    label: 'Lo stoma fa entrare l’aria'
  },
  two_pictures: {
    say: 'Sopra, la foglia sana. Sotto, la stessa foglia senza luce.',
    first: 1,
    second: 2,
    first_label: 'Con la luce',
    second_label: 'Senza luce'
  },
  picture_notes: {
    say: 'Tre cose da notare in questa immagine.',
    picture: 2,
    notes: [
      { text: 'Le nervature portano l’acqua' },
      { text: 'Il verde è la clorofilla' },
      { text: 'La cera evita che si secchi' }
    ]
  },
  quick_quiz: {
    say: 'Che cosa prende una pianta dall’aria per fare lo zucchero?',
    question: 'Che cosa prende una pianta dall’aria?',
    options: ['Ossigeno', 'Anidride carbonica', 'Azoto'],
    answer: 2
  },
  memory_trick: {
    say: 'Per ricordare le Alpi: ma con gran pena le reca giù.',
    phrase: 'Ma con gran pena le reca giù',
    letters: [
      { letter: 'Ma', stands_for: 'Marittime' },
      { letter: 'Con', stands_for: 'Cozie' },
      { letter: 'Gra', stands_for: 'Graie' },
      { letter: 'Pe', stands_for: 'Pennine' },
      { letter: 'Le', stands_for: 'Lepontine' },
      { letter: 'Re', stands_for: 'Retiche' },
      { letter: 'Ca', stands_for: 'Carniche' }
    ]
  },
  takeaway: {
    say: 'Prima mettiti alla prova, poi rileggi.',
    takeaway: 'Prima mettiti alla prova, poi rileggi',
    symbol: 'brain'
  }
};

const asScenes = (examples: Examples): Scene[] =>
  Object.entries(examples).map(([scene, fields]) => sceneSchema.parse({ scene, ...fields }));

/** One plausible scene for every preset, in each language Study speaks. */
export const exampleScenes = { en: asScenes(english), it: asScenes(italian) };

/** What to fill every field of a preset with. */
interface Filling {
  /** The next text, as a function that gives its first characters. */
  text(): (length: number) => string;
  readonly symbol: string;
  /** Leaves out what may be left out, and makes every list as short as it may be. */
  readonly spare?: true;
}

const filledScenes = (filling: Filling): Scene[] =>
  Object.entries(scenePresets).map(([scene, { fields, list }]) => {
    const content = filled(z.object(fields), filling) as Record<string, unknown>;

    if (list) content[list.field] = (content[list.field] as unknown[]).slice(0, list.most);

    return sceneSchema.parse(
      consistent({ scene, say: words(filling.spare ? 9 : 240), ...content })
    );
  });

/** Every preset with each field as long as it may be, in ordinary words. */
export const fullestScenes = () => filledScenes({ text: () => words, symbol: 'leaf' });

/** Every preset with as little in it as it accepts, and a drawing that does not exist. */
export const sparsestScenes = () =>
  filledScenes({ text: () => () => 'Ion', symbol: 'quark', spare: true });

const oddTexts = [
  'Donaudampfschifffahrtsgesellschaftskapitänswitwenrentenauszahlungsstelle',
  '植物は太陽の光を使って水と二酸化炭素から糖と酸素を作り出します',
  'พืชใช้แสงแดดเปลี่ยนน้ำและคาร์บอนไดออกไซด์ให้เป็นน้ำตาลและออกซิเจน'
];

/**
 * Every preset with each field as long as it may be, in one long word or in a script without
 * spaces. The first field gets the text at `first`, and each one after it the next.
 */
export function oddScenes(first = 0): Scene[] {
  let next = first;

  return filledScenes({
    text() {
      const text = oddTexts[next++ % oddTexts.length]!;

      return (length) => text.repeat(length).slice(0, length);
    },
    symbol: 'quark'
  });
}

/** The same texts, no longer than before, each with a number of its own. */
const different = (texts: readonly string[]) =>
  texts.map((text, index) => `${index + 1}${text.slice(1)}`);

/** Values that only make sense together. */
function consistent(content: Record<string, unknown>) {
  const { shares, marks } = content as Record<string, object[] | undefined>;

  return {
    ...content,
    ...(shares && {
      shares: shares.map((share) => ({ ...share, percent: 100 / shares.length }))
    }),
    ...(marks && { marks: marks.map((mark, index) => ({ ...mark, at: 2 + index * 32 })) }),
    ...(content.scene === 'quick_quiz' && { options: different(content.options as string[]) })
  };
}

function filled(schema: z.ZodType, filling: Filling, field = ''): unknown {
  if (schema instanceof z.ZodOptional)
    return filling.spare ? undefined : filled(schema.unwrap() as z.ZodType, filling, field);

  if (schema instanceof z.ZodObject)
    return Object.fromEntries(
      Object.entries(schema.shape as z.ZodRawShape).map(([name, inner]) => [
        name,
        filled(inner as z.ZodType, filling, name)
      ])
    );

  if (schema instanceof z.ZodArray) {
    const { minItems = 0, maxItems = 0 } = z.toJSONSchema(schema);

    return Array.from({ length: filling.spare ? minItems : maxItems }, () =>
      filled(schema.element as z.ZodType, filling)
    );
  }

  if (schema instanceof z.ZodEnum) return schema.options.at(-1);

  if (schema instanceof z.ZodString) return filledText(schema, filling, field);

  return schema instanceof z.ZodBoolean ? !filling.spare : 1;
}

function filledText(schema: z.ZodString, { text, symbol }: Filling, field: string): string {
  // The line of an entry is heard, not drawn. A short one keeps as many entries on a page as fit.
  if (field === 'say') return 'It says so.';

  return field.endsWith('symbol') ? symbol : longest(schema, text());
}

/** As much of a text as a field accepts, which may be more or less than its writer is asked for. */
function longest(schema: z.ZodString, text: (length: number) => string): string {
  let length = z.toJSONSchema(schema).maxLength! * 2;

  while (length > 1 && !schema.safeParse(text(length)).success) length -= 1;

  return text(length);
}

/** Long everyday words, cut to `length` characters. */
const words = (length: number) => 'responsabilizzarmi '.repeat(length).slice(0, length).trimEnd();
