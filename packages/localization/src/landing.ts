/** Marketing copy for the Notes, Materials and Practice workflows, in both shipped languages. */
const english = {
  quizExample: {
    format: 'Question format',
    kinds: [
      'Single answer',
      'Multiple answers',
      'Written answer',
      'True or false',
      'Fill in the blank',
      'Matching pairs',
      'Put in order'
    ],
    multiplePrompt: 'Which cell parts are involved in storing DNA or controlling exchange?',
    blankReference: 'membrane',
    writtenPrompt: 'Explain why the cell needs a selectively permeable membrane.',
    booleanPrompt: 'The cell membrane lets every substance pass freely.',
    blankPrompt: 'The cell ___ controls what enters and leaves the cell.',
    matchPrompt: 'Match each part of the cell to its role.',
    matchParts: ['Membrane', 'Nucleus'],
    matchRoles: ['Controls exchange', 'Stores DNA'],
    orderPrompt: 'Put these steps in the order they happen.',
    orderItems: [
      'A substance reaches the membrane',
      'The membrane regulates its passage',
      'The substance enters the cell'
    ],
    sampleAnswer:
      'A selectively permeable membrane regulates exchange, keeping the conditions inside the cell suitable for life.',
    correctSequence: 'Arrival → regulated passage → entry.'
  },
  examples: {
    label: 'Interactive example · Sample biology material',
    notes: 'Notes',
    materials: 'Materials',
    practice: 'Practice',
    noteTitle: 'How cells move things',
    noteDraft: 'The cell membrane controls what enters and leaves the cell.',
    noteDemoHint: 'Changes stay in this example until you reload.',
    source: 'Lecture notes · Cell membranes',
    sourceLocator: 'Sample source · Page 1 · Membrane function',
    sourceText:
      'The selectively permeable membrane regulates exchange between the cell and its environment.',
    question: 'What does selectively permeable mean?',
    ask: 'Show sample answer',
    answer:
      'Some substances can cross the membrane while others cannot. The cell can regulate what enters and leaves.',
    pageTitle: 'Cell membranes & transport',
    pageIntro:
      'The plasma membrane is selectively permeable: it controls what enters and leaves the cell while maintaining the conditions inside.',
    pageHeading: 'Two ways across the membrane',
    passive: 'Passive transport',
    active: 'Active transport',
    passiveBody: 'Moves down the concentration gradient. No ATP required.',
    activeBody: 'Moves against the concentration gradient. Requires energy.',
    flashPrompt: 'What does the cell membrane do?',
    flashAnswer: 'It controls the movement of substances into and out of the cell.',
    hide: 'Hide answer',
    quizPrompt: 'Which part controls what enters and leaves the cell?',
    quizChoices: ['The nucleus', 'The cell membrane', 'The mitochondria']
  },
  home: {
    product: 'Product',
    privacy: 'Your data',
    title: ['Everything you study.', 'In a space that’s yours.'],
    lead: 'Notes, sources, flashcards and practice. A desktop workspace for learning from your own material.',
    download: 'Download Study',
    source: 'View source',
    platforms: 'Free and open source. For macOS, Windows and Linux.',
    featuresTitle: 'From your first note to what you know.',
    productStory: [
      {
        title: 'Give every idea a place.',
        emphasis: '',
        lead: 'Write notes and upload original files to Materials in the same subject.',
        detail: '',
        link: 'Explore notes and sources',
        target: 'docs/notes/'
      },
      {
        title: 'Ask a question. Keep the evidence.',
        emphasis: '',
        lead: 'Ask the notebook assistant about your material and follow citations to their sources.',
        detail: '',
        link: 'Questions and answers',
        target: 'docs/answers/'
      },
      {
        title: 'Make sense of',
        emphasis: 'what you collect.',
        lead: 'Generate study notes in Practice from the sources you choose.',
        detail:
          'Ask for a summary or an explanation, then edit the result and revisit earlier versions.',
        link: 'Explore study notes',
        target: 'docs/pages/'
      },
      {
        title: 'Read it.',
        emphasis: 'Recall it. Know it.',
        lead: 'Create flashcards from the material you choose.',
        detail:
          'Try first, reveal the answer, then rate your recall. Return when cards are due or replay the set.',
        link: 'Explore flashcards',
        target: 'docs/flashcards/'
      }
    ],
    practiceTitle: 'Put your knowledge to work.',
    practiceLead:
      'Create a quiz from your study material and focus on what you need. Review your answers, explanations and saved results.',
    quizFormats: [
      'Single answer',
      'Multiple answers',
      'Written answers',
      'True or false',
      'Fill in the blanks',
      'Matching pairs',
      'Put in order'
    ],
    practiceLink: 'Explore practice',
    ownershipTitle: ['Your data.', 'On your computer.'],
    ownershipLead:
      'Your notes, materials and study notes live on your device. Export your work. Keep control of what you create.',
    aiTitle: 'AI with your ChatGPT plan.',
    aiBody:
      'AI tasks use your ChatGPT plan and send the required material through that connection.',
    openTitle: 'Free and open source.',
    openBody: 'Read the code, see how Study works, or help make it better.',
    downloadTitle: 'Download Study.',
    downloadLead: 'Choose your desktop platform. Free and open source.'
  },

  docsScreenshotOpen: 'Open full-resolution screenshot',
  docsOnThisPage: 'On this page',
  docsStepDetails: 'Instructions and details',
  docsNavigation: {
    lead: 'Write notes, upload files in Materials, then generate study notes or practice from the sources you choose. Follow the workflow or jump to the guide you need.',
    sections: {
      start: 'Get started',
      capture: 'Capture material',
      pages: 'Study notes',
      practice: 'Practice',
      reference: 'Reference'
    },
    descriptions: {
      start: 'Install Study and take your first note through to practice.',
      capture: 'Collect notes and sources, ask questions and check the evidence.',
      pages: 'Generate study notes in Practice and revise them in the editor.',
      practice: 'Generate exercises and flashcards from the sources you choose.',
      reference: 'Find saved work, use shortcuts and manage settings, data and background work.'
    }
  },
  previewMetadata: {
    page: {
      title: 'Study notes preview',
      description: 'Read and edit sample study notes on cell membranes.'
    },
    source: {
      title: 'Source preview',
      description: 'Read a sample source passage on how the cell membrane controls exchange.'
    },
    quiz: {
      title: 'Quiz preview',
      description: 'Try sample cell biology questions and review the result.'
    },
    flashcards: {
      title: 'Flashcard preview',
      description: 'Reveal and rate sample flashcards on cell membranes.'
    }
  }
} as const;

type Widen<T> = T extends string
  ? string
  : T extends readonly (infer Item)[]
    ? readonly Widen<Item>[]
    : { [Key in keyof T]: Widen<T[Key]> };

type Copy = Widen<typeof english>;

const italian: Copy = {
  quizExample: {
    format: 'Tipo di domanda',
    kinds: [
      'Una risposta',
      'Più risposte',
      'Risposta scritta',
      'Vero o falso',
      'Testo da completare',
      'Abbinamenti',
      'Ordinamento'
    ],
    multiplePrompt: 'Quali parti della cellula conservano il DNA o controllano gli scambi?',
    blankReference: 'membrana',
    writtenPrompt: 'Spiega perché la cellula ha bisogno di una membrana selettivamente permeabile.',
    booleanPrompt: 'La membrana cellulare lascia passare liberamente qualsiasi sostanza.',
    blankPrompt: 'La ___ cellulare controlla ciò che entra ed esce dalla cellula.',
    matchPrompt: 'Abbina ogni parte della cellula alla sua funzione.',
    matchParts: ['Membrana', 'Nucleo'],
    matchRoles: ['Controlla gli scambi', 'Conserva il DNA'],
    orderPrompt: 'Metti questi passaggi nell’ordine in cui avvengono.',
    orderItems: [
      'Una sostanza raggiunge la membrana',
      'La membrana ne regola il passaggio',
      'La sostanza entra nella cellula'
    ],
    sampleAnswer:
      'Una membrana selettivamente permeabile regola gli scambi e mantiene le condizioni interne adatte alla vita della cellula.',
    correctSequence: 'Arrivo → passaggio regolato → ingresso.'
  },
  examples: {
    label: 'Esempio interattivo · Materiale di biologia',
    notes: 'Note',
    materials: 'Materiali',
    practice: 'Esercitazioni',
    noteTitle: 'Come le cellule trasportano le sostanze',
    noteDraft: 'La membrana cellulare controlla ciò che entra ed esce dalla cellula.',
    noteDemoHint: 'Le modifiche restano nell’esempio fino al prossimo caricamento.',
    source: 'Appunti della lezione · Membrane cellulari',
    sourceLocator: 'Fonte di esempio · Pagina 1 · Funzione della membrana',
    sourceText:
      'La membrana selettivamente permeabile regola gli scambi fra la cellula e l’ambiente.',
    question: 'Che cosa significa selettivamente permeabile?',
    ask: 'Mostra la risposta di esempio',
    answer:
      'Alcune sostanze possono attraversare la membrana, altre no. La cellula può regolare ciò che entra ed esce.',
    pageTitle: 'Membrane cellulari e trasporto',
    pageIntro:
      'La membrana plasmatica è selettivamente permeabile: controlla ciò che entra ed esce dalla cellula e mantiene le condizioni interne.',
    pageHeading: 'Due modi per attraversare la membrana',
    passive: 'Trasporto passivo',
    active: 'Trasporto attivo',
    passiveBody: 'Segue il gradiente di concentrazione. Non richiede ATP.',
    activeBody: 'Va contro il gradiente di concentrazione. Richiede energia.',
    flashPrompt: 'Che cosa fa la membrana cellulare?',
    flashAnswer: 'Controlla il movimento delle sostanze dentro e fuori dalla cellula.',
    hide: 'Nascondi la risposta',
    quizPrompt: 'Quale parte controlla ciò che entra ed esce dalla cellula?',
    quizChoices: ['Il nucleo', 'La membrana cellulare', 'I mitocondri']
  },
  home: {
    product: 'Prodotto',
    privacy: 'I tuoi dati',
    title: ['Tutto ciò che studi.', 'In uno spazio tutto tuo.'],
    lead: 'Appunti, fonti, flashcard ed esercizi. Uno spazio desktop per imparare dal tuo materiale.',
    download: 'Scarica Study',
    source: 'Vedi il codice',
    platforms: 'Gratis e open source. Per macOS, Windows e Linux.',
    featuresTitle: 'Dai primi appunti a ciò che sai.',
    productStory: [
      {
        title: 'Un posto per ogni idea.',
        emphasis: '',
        lead: 'Scrivi note e carica i file originali in Materiali nella stessa materia.',
        detail: '',
        link: 'Scopri note e fonti',
        target: 'docs/notes/'
      },
      {
        title: 'Fai una domanda. Ritrova le fonti.',
        emphasis: '',
        lead: 'Fai domande sul tuo materiale all’assistente delle note e segui le citazioni fino alle fonti.',
        detail: '',
        link: 'Domande e risposte',
        target: 'docs/answers/'
      },
      {
        title: 'Dai forma a',
        emphasis: 'ciò che raccogli.',
        lead: 'Genera appunti di studio in Esercitazioni dalle fonti che scegli.',
        detail:
          'Chiedi un riassunto o una spiegazione, poi modifica il risultato e rileggi le versioni precedenti.',
        link: 'Scopri gli appunti di studio',
        target: 'docs/pages/'
      },
      {
        title: 'Leggi.',
        emphasis: 'Ricorda. Impara.',
        lead: 'Crea flashcard dal materiale che scegli.',
        detail:
          'Prova a ricordare, rivela la risposta e valuta come è andata. Riprendi le carte da ripassare o ricomincia il set.',
        link: 'Scopri le flashcard',
        target: 'docs/flashcards/'
      }
    ],
    practiceTitle: 'Metti alla prova ciò che sai.',
    practiceLead:
      'Crea un quiz dal tuo materiale di studio e concentrati su ciò che ti serve. Rivedi risposte, spiegazioni e risultati salvati.',
    quizFormats: [
      'Una risposta',
      'Più risposte',
      'Risposte scritte',
      'Vero o falso',
      'Testi da completare',
      'Abbinamenti',
      'Ordinamento'
    ],
    practiceLink: 'Scopri le esercitazioni',
    ownershipTitle: ['I tuoi dati.', 'Sul tuo computer.'],
    ownershipLead:
      'Note, materiali e appunti di studio risiedono sul tuo dispositivo. Esporta il lavoro. Mantieni il controllo di ciò che crei.',
    aiTitle: 'AI con il tuo piano ChatGPT.',
    aiBody:
      'Le attività AI usano il tuo piano ChatGPT e inviano il materiale necessario tramite quella connessione.',
    openTitle: 'Gratis e open source.',
    openBody: 'Leggi il codice, scopri come funziona Study o contribuisci a migliorarlo.',
    downloadTitle: 'Scarica Study.',
    downloadLead: 'Scegli la tua piattaforma desktop. Gratis e open source.'
  },

  docsScreenshotOpen: 'Apri la schermata a piena risoluzione',
  docsOnThisPage: 'In questa pagina',
  docsStepDetails: 'Istruzioni e dettagli',
  docsNavigation: {
    lead: 'Scrivi note, carica i file in Materiali e genera appunti di studio o esercitazioni dalle fonti che scegli. Segui il percorso o apri la guida che ti serve.',
    sections: {
      start: 'Per iniziare',
      capture: 'Raccogliere il materiale',
      pages: 'Appunti di studio',
      practice: 'Esercitarsi',
      reference: 'Consultazione'
    },
    descriptions: {
      start: 'Installa Study e porta la prima nota fino alle esercitazioni.',
      capture: 'Raccogli appunti e fonti, fai domande e controlla i passaggi citati.',
      pages: 'Genera appunti di studio in Esercitazioni e rivedili nell’editor.',
      practice: 'Genera esercizi e flashcard dalle fonti che scegli.',
      reference:
        'Ritrova il lavoro, usa le scorciatoie e gestisci impostazioni, dati e attività in corso.'
    }
  },
  previewMetadata: {
    page: {
      title: 'Anteprima degli appunti di studio',
      description: 'Leggi e modifica un esempio di appunti sulle membrane cellulari.'
    },
    source: {
      title: 'Anteprima della fonte',
      description: 'Leggi un passaggio di esempio sugli scambi attraverso la membrana cellulare.'
    },
    quiz: {
      title: 'Anteprima del quiz',
      description: 'Prova domande di biologia cellulare e rivedi il risultato.'
    },
    flashcards: {
      title: 'Anteprima delle flashcard',
      description: 'Mostra e valuta le risposte delle flashcard sulle membrane cellulari.'
    }
  }
};

export const landingCopy = { en: english, it: italian };

export { utilityExampleCopy } from './landing-utility.ts';
