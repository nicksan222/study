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
    hand: { materials: 'real papers, open one', demo: 'this one works, try it' },
    demo: {
      label: 'A sample quiz in Study',
      subject: 'Research methods',
      materialsTitle: 'Materials',
      ready: 'Ready for AI',
      status: { idle: '4 materials', working: 'working', quiz: '4 questions' },
      idleTitle: 'Test yourself on these materials',
      idleBody:
        'Four open-access papers are ready. Open one to read it, or let Study write the questions and link every answer to the page it came from.',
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
          text: 'What is p-hacking?',
          options: [
            'Repeating an experiment until it replicates',
            'Collecting or selecting data or analyses until a result becomes significant',
            'Publishing only studies with large samples',
            'Reporting P values to three decimal places'
          ],
          answer: 1,
          source: {
            paper: 'p-hacking',
            quote:
              'One type of bias, known as “p-hacking,” occurs when researchers collect or select data or statistical analyses until nonsignificant results become significant.'
          }
        },
        {
          text: 'A test of the null hypothesis gives P = 0.01. How likely is the null hypothesis to be true?',
          options: ['1 %', '99 %', '5 %', 'The P value does not say'],
          answer: 3,
          source: {
            paper: 'statistical-tests',
            quote:
              'The P value assumes the test hypothesis is true—it is not a hypothesis probability and may be far from any reasonable probability for the test hypothesis.'
          }
        },
        {
          text: 'What is the standard way to track how analysis code changes?',
          options: [
            'A version control system',
            'A dated copy of each file',
            'Comments at the top of each script',
            'A lab notebook'
          ],
          answer: 0,
          source: {
            paper: 'reproducible-research',
            quote:
              'The standard solution to track evolution of code is to use a version control system [15], such as Subversion, Git, or Mercurial.'
          }
        },
        {
          text: 'When should you optimize scientific software?',
          options: [
            'Before writing any tests',
            'While writing each line',
            'Only after it works correctly',
            'Never, hardware keeps getting faster'
          ],
          answer: 2,
          source: {
            paper: 'scientific-computing',
            quote: 'Optimize software only after it works correctly.'
          }
        }
      ]
    },
    reader: {
      label: 'Material reader',
      pages: '{count} pages',
      page: 'Page {page}',
      close: 'Close',
      original: 'Open the original',
      licence: 'Licence',
      loading: 'Opening the paper',
      failed: 'The paper could not be opened. Check your connection and try again.',
      retry: 'Try again'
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
        sampleTitle: 'Reading a P value',
        sample: [
          {
            text: 'A P value is not the chance that a hypothesis is true. ',
            sourced: 'It assumes the tested hypothesis is true and shows how well the data fit it.',
            source: {
              paper: 'statistical-tests',
              quote:
                'The P value assumes the test hypothesis is true—it is not a hypothesis probability and may be far from any reasonable probability for the test hypothesis.'
            }
          },
          {
            text: 'Significant does not mean large. ',
            sourced: 'With a big enough sample, a tiny effect gets a very low P value.',
            source: {
              paper: 'p-hacking',
              quote:
                'For example, it is often equated with the strength of a relationship, but a tiny effect size can have very low p-values with a large enough sample size.'
            }
          }
        ],
        show: 'Show sources',
        hide: 'Hide sources'
      },
      flashcards: {
        title: 'Flashcards',
        body: 'One question per card, one answer, and the page it was taken from. Press the card to flip it.',
        question: 'What does p-hacking do to the p-curve?',
        hint: 'Press to show the answer',
        answer: 'It piles up P values just below 0.05, the usual significance threshold.',
        source: {
          paper: 'p-hacking',
          quote:
            'Consequently, a p-hacked p-curve will have an overabundance of p-values just below 0.05 [12,40,41].'
        }
      },
      quizzes: {
        title: 'Quizzes',
        body: 'Find out what you remember before the exam. Each answer tells you why, and where it is written.',
        question: 'A small study finds no significant effect. What does that show?',
        options: [
          'The effect is small',
          'There is no effect',
          'Not much on its own',
          'The data were p-hacked'
        ],
        answer: 2,
        correct: 'Correct. In a small study, even a large effect can fail to reach significance.',
        wrong:
          'Not this one. In a small study, even a large effect can fail to reach significance.',
        source: {
          paper: 'statistical-tests',
          quote:
            'Especially when a study is small, even large effects may be “drowned in noise” and thus fail to be detected as statistically significant by a statistical test.'
        }
      },
      assistant: {
        eyebrow: 'Assistant',
        title: 'It answers from your material, and shows you where.',
        body: 'Ask a question about a subject. The answer comes with numbered sources, and each one opens the passage it came from.',
        question: 'Why should I record the random seed?',
        answer:
          'With the same seed the random numbers come out the same, so your results can be reproduced exactly, not only approximately.',
        cite: 'Source 1',
        paper: 'reproducible-research',
        passage: [
          'For analyses that involve random numbers, this means that the random seed should be recorded. ',
          'This allows results to be reproduced exactly by providing the same seed to the random number generator in future runs.',
          ' As a minimum, you should note which analysis steps involve randomness, so that a certain level of discrepancy can be anticipated when reproducing the results.'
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
    hand: { materials: 'articoli veri, aprine uno', demo: 'questo funziona, provalo' },
    demo: {
      label: 'Un quiz di esempio in Study',
      subject: 'Metodologia della ricerca',
      materialsTitle: 'Materiali',
      ready: 'Pronto per l’IA',
      status: { idle: '4 materiali', working: 'al lavoro', quiz: '4 domande' },
      idleTitle: 'Mettiti alla prova su questi materiali',
      idleBody:
        'Quattro articoli open access sono pronti. Aprine uno per leggerlo, oppure lascia che Study scriva le domande e colleghi ogni risposta alla pagina da cui viene.',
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
          text: 'Che cos’è il p-hacking?',
          options: [
            'Ripetere un esperimento finché non si replica',
            'Raccogliere o scegliere dati o analisi finché un risultato non diventa significativo',
            'Pubblicare solo studi con campioni grandi',
            'Riportare i valori P con tre decimali'
          ],
          answer: 1,
          source: {
            paper: 'p-hacking',
            quote:
              'One type of bias, known as “p-hacking,” occurs when researchers collect or select data or statistical analyses until nonsignificant results become significant.'
          }
        },
        {
          text: 'Un test dell’ipotesi nulla dà P = 0,01. Quanto è probabile che l’ipotesi nulla sia vera?',
          options: ['1 %', '99 %', '5 %', 'Il valore P non lo dice'],
          answer: 3,
          source: {
            paper: 'statistical-tests',
            quote:
              'The P value assumes the test hypothesis is true—it is not a hypothesis probability and may be far from any reasonable probability for the test hypothesis.'
          }
        },
        {
          text: 'Qual è il modo standard per tenere traccia di come cambia il codice di un’analisi?',
          options: [
            'Un sistema di controllo di versione',
            'Una copia datata di ogni file',
            'Commenti in cima a ogni script',
            'Un quaderno di laboratorio'
          ],
          answer: 0,
          source: {
            paper: 'reproducible-research',
            quote:
              'The standard solution to track evolution of code is to use a version control system [15], such as Subversion, Git, or Mercurial.'
          }
        },
        {
          text: 'Quando conviene ottimizzare un software scientifico?',
          options: [
            'Prima di scrivere i test',
            'Mentre si scrive ogni riga',
            'Solo dopo che funziona correttamente',
            'Mai, l’hardware diventa sempre più veloce'
          ],
          answer: 2,
          source: {
            paper: 'scientific-computing',
            quote: 'Optimize software only after it works correctly.'
          }
        }
      ]
    },
    reader: {
      label: 'Lettore del materiale',
      pages: '{count} pagine',
      page: 'Pagina {page}',
      close: 'Chiudi',
      original: 'Apri l’originale',
      licence: 'Licenza',
      loading: 'Apertura dell’articolo',
      failed: 'Non è stato possibile aprire l’articolo. Controlla la connessione e riprova.',
      retry: 'Riprova'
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
        sampleTitle: 'Leggere un valore P',
        sample: [
          {
            text: 'Un valore P non è la probabilità che un’ipotesi sia vera. ',
            sourced:
              'Presuppone che l’ipotesi testata sia vera e misura quanto i dati vi si adattano.',
            source: {
              paper: 'statistical-tests',
              quote:
                'The P value assumes the test hypothesis is true—it is not a hypothesis probability and may be far from any reasonable probability for the test hypothesis.'
            }
          },
          {
            text: 'Significativo non vuol dire grande. ',
            sourced:
              'Con un campione abbastanza grande, anche un effetto minimo ha un valore P molto basso.',
            source: {
              paper: 'p-hacking',
              quote:
                'For example, it is often equated with the strength of a relationship, but a tiny effect size can have very low p-values with a large enough sample size.'
            }
          }
        ],
        show: 'Mostra le fonti',
        hide: 'Nascondi le fonti'
      },
      flashcards: {
        title: 'Flashcard',
        body: 'Una domanda per scheda, una risposta e la pagina da cui è tratta. Premi la scheda per girarla.',
        question: 'Che effetto ha il p-hacking sulla p-curve?',
        hint: 'Premi per vedere la risposta',
        answer: 'Accumula valori P appena sotto 0,05, la soglia di significatività abituale.',
        source: {
          paper: 'p-hacking',
          quote:
            'Consequently, a p-hacked p-curve will have an overabundance of p-values just below 0.05 [12,40,41].'
        }
      },
      quizzes: {
        title: 'Quiz',
        body: 'Scopri che cosa ricordi prima dell’esame. Ogni risposta ti dice perché, e dove sta scritto.',
        question: 'Uno studio piccolo non trova un effetto significativo. Che cosa dimostra?',
        options: [
          'Che l’effetto è piccolo',
          'Che non c’è alcun effetto',
          'Da solo, poco',
          'Che i dati sono stati manipolati'
        ],
        answer: 2,
        correct:
          'Corretto. In uno studio piccolo anche un effetto grande può non risultare significativo.',
        wrong:
          'Non è questa. In uno studio piccolo anche un effetto grande può non risultare significativo.',
        source: {
          paper: 'statistical-tests',
          quote:
            'Especially when a study is small, even large effects may be “drowned in noise” and thus fail to be detected as statistically significant by a statistical test.'
        }
      },
      assistant: {
        eyebrow: 'Assistente',
        title: 'Risponde in base al tuo materiale e ti mostra dove.',
        body: 'Fai una domanda su una materia. La risposta arriva con fonti numerate, e ognuna apre il passaggio da cui viene.',
        question: 'Perché dovrei annotare il seed casuale?',
        answer:
          'Con lo stesso seed i numeri casuali escono uguali, quindi i risultati si possono riprodurre esattamente, non solo in modo approssimativo.',
        cite: 'Fonte 1',
        paper: 'reproducible-research',
        passage: [
          'For analyses that involve random numbers, this means that the random seed should be recorded. ',
          'This allows results to be reproduced exactly by providing the same seed to the random number generator in future runs.',
          ' As a minimum, you should note which analysis steps involve randomness, so that a certain level of discrepancy can be anticipated when reproducing the results.'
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
