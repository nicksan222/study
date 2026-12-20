/** The landing page's marketing copy, in both shipped languages. */
const english = {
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
  }
} as const;

type Widen<T> = T extends string
  ? string
  : T extends readonly (infer Item)[]
    ? readonly Widen<Item>[]
    : { [Key in keyof T]: Widen<T[Key]> };

type Copy = Widen<typeof english>;

const italian: Copy = {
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
  }
};

export const landingCopy = { en: english, it: italian };
