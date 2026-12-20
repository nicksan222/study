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
    guide: {
      gather: {
        title: 'In the lecture hall',
        notes: 'Write in your notebook or dictate an idea before it slips away.',
        materials: 'File the slides and readings alongside your notes, by subject.'
      },
      connect: {
        title: 'Back at your desk',
        search: 'Ask a question and follow the citation back to the passage.',
        summaries: 'Bring the key ideas from several readings into one editable summary.'
      },
      practice: {
        title: 'Before the exam',
        flashcards: 'Flip through flashcards from your own notes.',
        quizzes: 'Try a quiz for feedback, or work through a written exam in your own words.'
      }
    },
    privacy: 'Your data',
    navigation: 'Site navigation',
    menu: 'Menu',
    title: ['From class', 'to exam day.'],
    lead: 'Write or dictate notes, organize readings by subject and find answers in your sources. Turn those sources into summaries and flashcards, then practice with quizzes and written exams.',
    explore: 'How Study works',
    download: 'Download Study',
    source: 'View source',
    platforms: 'Free and open source. For macOS, Windows and Linux.',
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

  docsOnThisPage: 'On this page',
  docsStepDetails: 'Instructions and details',
  docsNavigation: {
    lead: 'Write notes, upload files in Materials, then generate study notes or practice from the sources you choose. Follow the workflow or jump to the guide you need.',
    sections: {
      start: 'Get started',
      capture: 'Capture material',
      pages: 'Study notes',
      practice: 'Practice',
      reference: 'Reference',
      legal: 'Legal'
    },
    descriptions: {
      start: 'Install Study and take your first note through to practice.',
      capture: 'Collect notes and sources, ask questions and check the evidence.',
      pages: 'Generate study notes in Practice and revise them in the editor.',
      practice: 'Generate exercises and flashcards from the sources you choose.',
      reference: 'Find saved work, use shortcuts and manage settings, data and background work.',
      legal: 'Read how personal data is handled and the terms for using Study.'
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
    guide: {
      gather: {
        title: 'A lezione',
        notes: 'Scrivi nel quaderno o detta un’idea prima di perderla.',
        materials: 'Raccogli slide, letture e appunti per materia.'
      },
      connect: {
        title: 'Alla scrivania',
        search: 'Fai una domanda e segui la citazione per rileggere il passaggio.',
        summaries: 'Riunisci le idee di più letture in un riassunto che puoi modificare.'
      },
      practice: {
        title: 'Prima dell’esame',
        flashcards: 'Ripassa con le flashcard ricavate dai tuoi appunti.',
        quizzes:
          'Prova un quiz e rileggi le spiegazioni, oppure affronta un esame scritto con parole tue.'
      }
    },
    privacy: 'I tuoi dati',
    navigation: 'Navigazione del sito',
    menu: 'Menu',
    title: ['Dagli appunti', 'all’esame.'],
    lead: 'Scrivi o detta gli appunti, raccogli le letture per materia e trova le risposte nelle tue fonti. Usa il materiale per creare riassunti, flashcard e quiz o per esercitarti con un esame scritto.',
    explore: 'Come funziona Study',
    download: 'Scarica Study',
    source: 'Vedi il codice',
    platforms: 'Gratis e open source. Per macOS, Windows e Linux.',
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

  docsOnThisPage: 'In questa pagina',
  docsStepDetails: 'Istruzioni e dettagli',
  docsNavigation: {
    lead: 'Scrivi note, carica i file in Materiali e genera appunti di studio o esercitazioni dalle fonti che scegli. Segui il percorso o apri la guida che ti serve.',
    sections: {
      start: 'Per iniziare',
      capture: 'Raccogliere il materiale',
      pages: 'Appunti di studio',
      practice: 'Esercitarsi',
      reference: 'Consultazione',
      legal: 'Note legali'
    },
    descriptions: {
      start: 'Installa Study e porta la prima nota fino alle esercitazioni.',
      capture: 'Raccogli appunti e fonti, fai domande e controlla i passaggi citati.',
      pages: 'Genera appunti di studio in Esercitazioni e rivedili nell’editor.',
      practice: 'Genera esercizi e flashcard dalle fonti che scegli.',
      reference:
        'Ritrova il lavoro, usa le scorciatoie e gestisci impostazioni, dati e attività in corso.',
      legal: 'Leggi come sono trattati i dati personali e le condizioni d’uso di Study.'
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
