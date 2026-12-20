/** The landing page's marketing copy, in both shipped languages. */
const english = {
  home: {
    product: 'Product',
    privacy: 'Your data',
    navigation: 'Site navigation',
    menu: 'Menu',
    title: ['A calm place for', 'everything you learn.'],
    lead: 'Add your lecture PDFs, slides, documents, web pages and notes. Study turns them into study notes, flashcards and quizzes, with an assistant that answers from your material and cites it.',
    download: 'Download Study',
    browser: 'Open in browser',
    source: 'View source',
    sourceBadge: ['open source', 'Read the code on GitHub'],
    platforms: 'Free and open source. For macOS, Windows and Linux.',
    hand: { materials: 'your materials', demo: 'this one works, try it' },
    demo: {
      label: 'A sample quiz in Study',
      subject: 'Organic chemistry',
      materialsTitle: 'Materials',
      ready: 'Ready for AI',
      materials: [
        { kind: 'PDF', name: 'Lecture 4 · Substitution' },
        { kind: 'PDF', name: 'Lecture 5 · Carbocations' },
        { kind: 'PPTX', name: 'Week 3 slides' },
        { kind: 'DOCX', name: 'Seminar handout' },
        { kind: 'URL', name: 'Solvent effects, course page' }
      ],
      status: { idle: '5 materials', working: 'working', quiz: '4 questions' },
      idleTitle: 'Test yourself on these materials',
      idleBody:
        '5 materials are ready. Study writes the questions and links every answer to the page it came from.',
      generate: 'Generate quiz',
      reading: 'Reading your materials',
      generating: 'Generating quiz',
      progress: '{current} of {total}',
      correct: 'Correct.',
      wrong: 'Not this one.',
      correctMark: 'Correct',
      pickedMark: 'Your answer',
      next: 'Next question',
      result: 'See result',
      finished: 'Quiz finished',
      score: '{score} of {total} correct',
      finishedBody: 'Every answer links to its source, so you can check the ones you missed.',
      startOver: 'Start over',
      tryAgain: 'Try again',
      questions: [
        {
          text: 'Why does SN2 invert stereochemistry?',
          options: [
            'The carbocation is flat',
            'The nucleophile attacks opposite the leaving group',
            'The solvent rotates the molecule',
            'The leaving group returns on the other side'
          ],
          answer: 1,
          quote: 'Attack comes from the back side, directly opposite the leaving group.',
          source: 'Lecture 4 · Substitution, page 14'
        },
        {
          text: 'Which substrate reacts fastest by SN1?',
          options: ['tert-Butyl bromide', 'Methyl bromide', 'Ethyl bromide', 'Isopropyl bromide'],
          answer: 0,
          quote: 'Tertiary substrates give the most stable carbocation.',
          source: 'Lecture 5 · Carbocations, page 3'
        },
        {
          text: 'Which solvent favors SN2?',
          options: ['Water', 'Methanol', 'Acetone', 'Ethanol'],
          answer: 2,
          quote:
            'Polar aprotic solvents do not hydrogen-bond to the nucleophile, so it stays reactive.',
          source: 'Seminar handout, page 2'
        },
        {
          text: 'What sets the rate of an SN1 reaction?',
          options: [
            'Only the nucleophile concentration',
            'Both concentrations',
            'The volume of solvent',
            'Only the substrate concentration'
          ],
          answer: 3,
          quote:
            'The slow step is loss of the leaving group, so the rate depends on the substrate alone.',
          source: 'Lecture 4 · Substitution, page 16'
        }
      ]
    },
    formats: {
      label: 'Reads',
      items: ['lecture PDFs', 'slides', 'documents', 'web pages', 'your own notes']
    },
    features: {
      eyebrow: 'What you get',
      title: ['One pile of material. ', 'Four ways', ' to study it.'],
      lead: 'Everything below is made from what you added, and each piece links back to where it came from.',
      swipe: 'swipe for flashcards and quizzes',
      notes: {
        title: 'Study notes',
        body: 'A clean summary of a lecture or a whole subject, written from your sources and yours to edit.',
        sampleTitle: 'Nucleophilic substitution',
        sample: [
          [
            'SN2 happens in one step. ',
            'The rate depends on both the substrate and the nucleophile.'
          ],
          ['SN1 happens in two. ', 'The slow step is loss of the leaving group.']
        ],
        show: 'Show sources',
        hide: 'Hide sources'
      },
      flashcards: {
        title: 'Flashcards',
        body: 'One question per card, one answer, and the page it was taken from. Press the card to flip it.',
        question: 'Why does SN2 invert stereochemistry?',
        hint: 'Press to show the answer',
        answer:
          'The nucleophile attacks from the side opposite the leaving group, so the other three groups flip over.',
        source: 'Lecture 4 · Substitution, page 14'
      },
      quizzes: {
        title: 'Quizzes',
        body: 'Find out what you remember before the exam. Each answer tells you why, and where it is written.',
        question: 'Which is the best leaving group?',
        options: ['Iodide', 'Fluoride', 'Hydroxide', 'Amide'],
        answer: 0,
        correct: 'Correct. Iodide is the weakest base of the four, so it leaves most easily.',
        wrong: 'Not this one. Iodide is the weakest base of the four, so it leaves most easily.'
      },
      assistant: {
        eyebrow: 'Assistant',
        title: 'It answers from your material, and shows you where.',
        body: 'Ask a question about a subject. The answer comes with numbered sources, and each one opens the passage it came from.',
        question: 'Why is tert-butyl bromide so slow in SN2?',
        answer:
          'Three methyl groups crowd the back side of the carbon, so the nucleophile cannot reach it.',
        cite: 'Source 1',
        sourceKind: 'PDF',
        source: 'Lecture 4 · Substitution, page 15',
        passage: [
          'At a tertiary carbon the three alkyl groups ',
          'block back-side attack by the nucleophile',
          ', so the one-step pathway is effectively shut off.'
        ],
        again: 'Ask again',
        hint: 'Select source 1 to show or hide the highlight.'
      }
    },
    steps: {
      eyebrow: 'How it works',
      title: ['Three steps, and ', 'you choose', ' each one.'],
      items: [
        {
          title: 'Add material',
          body: 'Drop files into a subject or paste a link. Study extracts the text and tells you when each one is ready.'
        },
        {
          title: 'Ask for what you need',
          body: 'Generate study notes, flashcards or a quiz from one material or the whole subject. You see what the model is doing while it works.'
        },
        {
          title: 'Study from it',
          body: 'Read, review and test yourself. When something looks wrong, follow the source and check it.'
        }
      ]
    },
    principles: {
      eyebrow: 'Yours',
      title: ['Named, ', 'never mysterious.', ''],
      lead: 'Study is a tool you sit in for hours. It stays out of the way and is clear about what the model did.',
      items: [
        {
          title: 'You ask, then it generates',
          body: 'Notes, flashcards, quizzes and answers are made only when you press a button, and Study says what it is doing while it works.'
        },
        {
          title: 'Answers link to sources',
          body: 'Every answer shows the passage it rests on, in the material you added.'
        },
        {
          title: 'Your data, on your computer',
          body: 'Your notes, materials and everything Study makes from them live on your device. Export your work. Keep control of what you create.'
        },
        {
          title: 'AI on the account you connect',
          body: 'AI tasks run on your ChatGPT plan, Hugging Face credits, OpenRouter or a provider key you add, and send only the material each task needs.'
        },
        {
          title: 'Free and open source',
          body: 'Read the code, see how Study works, or help make it better.'
        }
      ]
    },
    downloadTitle: ['Start with the ', 'material', ' you already have.'],
    downloadLead: 'Choose your desktop platform. Free and open source.'
  }
} as const;

type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends readonly (infer Item)[]
      ? readonly Widen<Item>[]
      : { [Key in keyof T]: Widen<T[Key]> };

type Copy = Widen<typeof english>;

const italian: Copy = {
  home: {
    product: 'Prodotto',
    privacy: 'I tuoi dati',
    navigation: 'Navigazione del sito',
    menu: 'Menu',
    title: ['Un posto tranquillo per', 'tutto ciò che impari.'],
    lead: 'Aggiungi PDF delle lezioni, slide, documenti, pagine web e note. Study li trasforma in appunti di studio, flashcard e quiz, con un assistente che risponde in base al tuo materiale e cita le fonti.',
    download: 'Scarica Study',
    browser: 'Apri nel browser',
    source: 'Vedi il codice',
    sourceBadge: ['open source', 'Leggi il codice su GitHub'],
    platforms: 'Gratis e open source. Per macOS, Windows e Linux.',
    hand: { materials: 'i tuoi materiali', demo: 'questo funziona, provalo' },
    demo: {
      label: 'Un quiz di esempio in Study',
      subject: 'Chimica organica',
      materialsTitle: 'Materiali',
      ready: 'Pronto per l’IA',
      materials: [
        { kind: 'PDF', name: 'Lezione 4 · Sostituzione' },
        { kind: 'PDF', name: 'Lezione 5 · Carbocationi' },
        { kind: 'PPTX', name: 'Slide della settimana 3' },
        { kind: 'DOCX', name: 'Dispensa del seminario' },
        { kind: 'URL', name: 'Effetti del solvente, pagina del corso' }
      ],
      status: { idle: '5 materiali', working: 'al lavoro', quiz: '4 domande' },
      idleTitle: 'Mettiti alla prova su questi materiali',
      idleBody:
        '5 materiali sono pronti. Study scrive le domande e collega ogni risposta alla pagina da cui viene.',
      generate: 'Genera quiz',
      reading: 'Lettura dei materiali',
      generating: 'Generazione del quiz',
      progress: '{current} di {total}',
      correct: 'Corretto.',
      wrong: 'Non è questa.',
      correctMark: 'Risposta giusta',
      pickedMark: 'La tua risposta',
      next: 'Prossima domanda',
      result: 'Vedi il risultato',
      finished: 'Quiz terminato',
      score: '{score} su {total} corrette',
      finishedBody:
        'Ogni risposta rimanda alla sua fonte, così puoi controllare quelle che hai sbagliato.',
      startOver: 'Ricomincia',
      tryAgain: 'Riprova',
      questions: [
        {
          text: 'Perché la SN2 inverte la stereochimica?',
          options: [
            'Il carbocatione è planare',
            'Il nucleofilo attacca dal lato opposto al gruppo uscente',
            'Il solvente ruota la molecola',
            'Il gruppo uscente rientra dall’altro lato'
          ],
          answer: 1,
          quote: 'L’attacco avviene dal lato posteriore, opposto al gruppo uscente.',
          source: 'Lezione 4 · Sostituzione, pagina 14'
        },
        {
          text: 'Quale substrato reagisce più velocemente per via SN1?',
          options: [
            'Bromuro di terz-butile',
            'Bromuro di metile',
            'Bromuro di etile',
            'Bromuro di isopropile'
          ],
          answer: 0,
          quote: 'I substrati terziari danno il carbocatione più stabile.',
          source: 'Lezione 5 · Carbocationi, pagina 3'
        },
        {
          text: 'Quale solvente favorisce la SN2?',
          options: ['Acqua', 'Metanolo', 'Acetone', 'Etanolo'],
          answer: 2,
          quote:
            'I solventi polari aprotici non formano legami a idrogeno con il nucleofilo, che resta reattivo.',
          source: 'Dispensa del seminario, pagina 2'
        },
        {
          text: 'Che cosa determina la velocità di una reazione SN1?',
          options: [
            'Solo la concentrazione del nucleofilo',
            'Entrambe le concentrazioni',
            'Il volume del solvente',
            'Solo la concentrazione del substrato'
          ],
          answer: 3,
          quote:
            'Lo stadio lento è la perdita del gruppo uscente, quindi la velocità dipende solo dal substrato.',
          source: 'Lezione 4 · Sostituzione, pagina 16'
        }
      ]
    },
    formats: {
      label: 'Legge',
      items: ['PDF delle lezioni', 'slide', 'documenti', 'pagine web', 'le tue note']
    },
    features: {
      eyebrow: 'Che cosa ottieni',
      title: ['Tutto il tuo materiale. ', 'Quattro modi', ' per studiarlo.'],
      lead: 'Tutto ciò che vedi qui sotto nasce da quello che hai aggiunto, e ogni elemento rimanda al punto da cui viene.',
      swipe: 'scorri per flashcard e quiz',
      notes: {
        title: 'Appunti di studio',
        body: 'Un riassunto chiaro di una lezione o di un’intera materia, scritto a partire dalle tue fonti e che puoi modificare.',
        sampleTitle: 'Sostituzione nucleofila',
        sample: [
          [
            'La SN2 avviene in un solo stadio. ',
            'La velocità dipende sia dal substrato sia dal nucleofilo.'
          ],
          ['La SN1 avviene in due. ', 'Lo stadio lento è la perdita del gruppo uscente.']
        ],
        show: 'Mostra le fonti',
        hide: 'Nascondi le fonti'
      },
      flashcards: {
        title: 'Flashcard',
        body: 'Una domanda per scheda, una risposta e la pagina da cui è tratta. Premi la scheda per girarla.',
        question: 'Perché la SN2 inverte la stereochimica?',
        hint: 'Premi per vedere la risposta',
        answer:
          'Il nucleofilo attacca dal lato opposto al gruppo uscente, quindi gli altri tre sostituenti si rovesciano come un ombrello.',
        source: 'Lezione 4 · Sostituzione, pagina 14'
      },
      quizzes: {
        title: 'Quiz',
        body: 'Scopri che cosa ricordi prima dell’esame. Ogni risposta ti dice perché, e dove sta scritto.',
        question: 'Qual è il miglior gruppo uscente?',
        options: ['Ioduro', 'Fluoruro', 'Idrossido', 'Ammiduro'],
        answer: 0,
        correct:
          'Corretto. Lo ioduro è la base più debole delle quattro, quindi si stacca più facilmente.',
        wrong:
          'Non è questa. Lo ioduro è la base più debole delle quattro, quindi si stacca più facilmente.'
      },
      assistant: {
        eyebrow: 'Assistente',
        title: 'Risponde in base al tuo materiale e ti mostra dove.',
        body: 'Fai una domanda su una materia. La risposta arriva con fonti numerate, e ognuna apre il passaggio da cui viene.',
        question: 'Perché il bromuro di terz-butile è così lento nella SN2?',
        answer:
          'Tre gruppi metilici ingombrano il lato posteriore del carbonio, quindi il nucleofilo non riesce a raggiungerlo.',
        cite: 'Fonte 1',
        sourceKind: 'PDF',
        source: 'Lezione 4 · Sostituzione, pagina 15',
        passage: [
          'Su un carbonio terziario i tre gruppi alchilici ',
          'impediscono l’attacco posteriore del nucleofilo',
          ', e il meccanismo in un solo stadio è di fatto escluso.'
        ],
        again: 'Chiedi di nuovo',
        hint: 'Seleziona la fonte 1 per mostrare o nascondere l’evidenziazione.'
      }
    },
    steps: {
      eyebrow: 'Come funziona',
      title: ['Tre passi, e ognuno ', 'lo decidi tu', '.'],
      items: [
        {
          title: 'Aggiungi il materiale',
          body: 'Trascina i file in una materia o incolla un link. Study estrae il testo e ti avvisa quando ognuno è pronto.'
        },
        {
          title: 'Chiedi ciò che ti serve',
          body: 'Genera appunti, flashcard o un quiz da un materiale o dall’intera materia. Vedi che cosa fa il modello mentre lavora.'
        },
        {
          title: 'Mettiti a studiare',
          body: 'Leggi, ripassa e mettiti alla prova. Se qualcosa non torna, segui la fonte e controlla.'
        }
      ]
    },
    principles: {
      eyebrow: 'Tutto tuo',
      title: ['L’IA ', 'si dichiara', ', mai misteriosa.'],
      lead: 'Study è uno strumento su cui passi ore. Non ti intralcia e dice chiaramente che cosa ha fatto il modello.',
      items: [
        {
          title: 'Tu chiedi, poi genera',
          body: 'Appunti, flashcard, quiz e risposte nascono solo quando premi un pulsante, e Study dice che cosa sta facendo mentre lavora.'
        },
        {
          title: 'Le risposte rimandano alle fonti',
          body: 'Ogni risposta mostra il passaggio su cui si basa, nel materiale che hai aggiunto.'
        },
        {
          title: 'I tuoi dati, sul tuo computer',
          body: 'Le tue note, i materiali e tutto ciò che Study ne ricava restano sul tuo dispositivo. Esporta il lavoro. Mantieni il controllo di ciò che crei.'
        },
        {
          title: 'IA sull’account che colleghi',
          body: 'Le attività di IA usano il tuo piano ChatGPT, i crediti Hugging Face, OpenRouter o una chiave del provider che aggiungi, e inviano solo il materiale che serve a ciascuna.'
        },
        {
          title: 'Gratis e open source',
          body: 'Leggi il codice, scopri come funziona Study o contribuisci a migliorarlo.'
        }
      ]
    },
    downloadTitle: ['Inizia dal ', 'materiale', ' che hai già.'],
    downloadLead: 'Scegli la tua piattaforma desktop. Gratis e open source.'
  }
};

export const landingCopy = { en: english, it: italian };
