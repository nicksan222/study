import type { MaterialId, PageId, SourceId } from '@study/server/api';

import { noteBodies } from '#tooling/seed/builders/content';
import { createNote } from '#tooling/seed/harnesses/index';
import type { Created, ProjectHarness } from '#tooling/seed/harnesses/index';

const body = noteBodies(new URL('../../files/notes/history/', import.meta.url));

type HistoryLinks = Record<'industry' | 'europe' | 'timeline', Created<SourceId>> &
  Record<'review' | 'workbook' | 'chronology', Created<PageId>> &
  Record<'cards' | 'quiz' | 'dates', Created<MaterialId>>;

export function createHistoryNotes(project: ProjectHarness, links: HistoryLinks) {
  createNote(project, {
    title: 'Restaurazione',
    daysAgo: 14,
    body: body('restaurazione'),
    chat: [
      [
        'Quale obiettivo perseguì il Congresso di Vienna? Vorrei una risposta da due frasi per l’orale.',
        'Potresti dire così:\n\n> Le potenze cercarono un equilibrio europeo dopo Napoleone, combinando restaurazione dinastica, interessi territoriali e contenimento di nuove egemonie. Il ritorno delle dinastie non fu però applicato ovunque: Genova passò al Regno di Sardegna e Venezia all’Austria.\n\nLa seconda frase usa l’eccezione della tua tabella e mostra che non stai recitando una definizione.'
      ],
      [
        'E se mi chiedono perché la Grecia fu trattata diversamente?',
        'Parti dal principio, poi spiega l’eccezione:\n\n1. **Principio**: difendere i sovrani legittimi, quindi in teoria anche il sultano.\n2. **Interessi**: la Russia voleva pesare nei Balcani; Gran Bretagna e Francia non volevano lasciarle campo libero.\n3. **Opinione pubblica**: il filellenismo rese popolare la causa greca.\n4. **Esito**: nel 1827 le flotte delle tre potenze sconfissero quella ottomano-egiziana a Navarino; nel 1830 la Grecia fu riconosciuta indipendente.\n\nConclusione utile: la solidarietà fra sovrani valeva finché non urtava gli interessi strategici.'
      ]
    ],
    sources: [links.europe, links.timeline],
    pages: [links.review],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Fabbrica e lavoro',
    daysAgo: 13,
    body: body('fabbrica-e-lavoro'),
    sources: [links.industry],
    pages: [links.workbook],
    materials: [links.quiz]
  });
  createNote(project, {
    title: 'Carbone e vapore',
    daysAgo: 12,
    body: body('carbone-e-vapore'),
    chat: [
      [
        'Il tutor dice che la mia catena è «troppo lineare». Che cosa intende?',
        'Che ogni passaggio sembra prodotto solo da quello precedente. Nei tuoi appunti hai già la correzione: è un **circuito**.\n\n- Il carbone alimenta la macchina a vapore, *e* la macchina permette di estrarre più carbone.\n- Il ferro serve alle ferrovie, *e* le ferrovie fanno crescere la domanda di ferro.\n\nNel tema puoi aggiungere una frase sui limiti: energia, materiali e trasporti si rafforzarono a vicenda, ma non ovunque allo stesso ritmo, e molte fabbriche continuarono a usare l’acqua.'
      ]
    ],
    sources: [links.timeline, links.industry],
    pages: [links.review, links.chronology],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Urbanizzazione',
    daysAgo: 11,
    body: body('urbanizzazione'),
    sources: [links.industry],
    pages: [links.workbook],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Liberalismo e democrazia',
    daysAgo: 10,
    body: body('liberalismo-e-democrazia'),
    chat: [
      [
        'Fammi una domanda per vedere se ho capito la differenza',
        'Francia, anni Quaranta dell’Ottocento. Un deputato difende la libertà di stampa e il parlamento, ma si oppone ad abbassare il censo necessario per votare.\n\nCome lo classifichi, e quale delle due domande della tua nota ti ha aiutato?'
      ],
      [
        'Liberale moderato: vuole limitare il potere ma non allargare chi lo esercita',
        'Esatto. Hai usato entrambe le domande e hai evitato di chiamarlo «incoerente».\n\nOra il passo più difficile: nel 1848 quel deputato vede cadere la monarchia e nascere il suffragio maschile. Indica **una ragione** per cui potrebbe accettare la repubblica e **una** per cui, dopo giugno, potrebbe appoggiare l’ordine più della libertà.'
      ]
    ],
    sources: [links.europe],
    pages: [links.review, links.workbook],
    materials: [links.quiz]
  });
  createNote(project, {
    title: 'Le rivoluzioni del 1830',
    daysAgo: 9,
    body: body('rivoluzioni-del-1830'),
    sources: [links.timeline, links.europe],
    pages: [links.chronology],
    materials: [links.dates]
  });
  createNote(project, {
    title: 'Il 1848 europeo',
    daysAgo: 8,
    body: body('il-1848-europeo'),
    chat: [
      [
        'La tesi della mia scaletta regge?',
        'Sì, ed è una vera tesi: sostiene qualcosa che si può contestare. Il legame fra diffusione e divisione è il suo punto forte.\n\nDue correzioni:\n\n1. **Non basta la divisione.** Nel § 4 dici che gli eserciti rimasero fedeli. Anticipalo nella tesi, altrimenti sembra un’aggiunta.\n2. **Distingui i luoghi.** Giugno spiega Parigi, molto meno l’Ungheria, dove contarono la guerra e l’intervento russo del 1849.\n\nPossibile versione: *un’alleanza ampia e vaga favorì la diffusione delle rivolte; una volta al governo si divise, mentre le monarchie conservavano la forza militare per reagire.*'
      ],
      [
        'Dove metto la Gran Bretagna?',
        'Nel § 1, come confronto, in due righe. Anche lì c’erano crisi economica e protesta: i cartisti presentarono la terza petizione nell’aprile 1848. Mancò però una rivoluzione.\n\nFra le spiegazioni discusse ci sono la riforma del 1832, che aveva avvicinato parte della borghesia alle istituzioni, l’abolizione dei dazi sul grano nel 1846 e la preparazione delle autorità. Presentale come fattori possibili: una sola causa non basta.'
      ]
    ],
    sources: [links.europe, links.timeline],
    pages: [links.review, links.workbook],
    materials: [links.cards, links.quiz]
  });
  createNote(project, {
    title: 'Questione nazionale',
    daysAgo: 7,
    body: body('questione-nazionale'),
    sources: [links.europe],
    pages: [links.workbook],
    materials: [links.quiz]
  });
  createNote(project, {
    title: 'Risorgimento',
    daysAgo: 6,
    body: body('risorgimento'),
    chat: [
      [
        'Mi aiuti a spiegare Villafranca in un minuto?',
        'Prova con quattro frasi, una per passaggio:\n\n1. **Situazione**: nel giugno 1859 francesi e sardi hanno vinto a Magenta e a Solferino e San Martino.\n2. **Decisione**: l’11 luglio Napoleone III firma l’armistizio con l’Austria senza un vero accordo con Cavour.\n3. **Motivi**: perdite molto alte, timore di un intervento prussiano, insurrezioni nell’Italia centrale che superavano i suoi piani.\n4. **Effetti**: la Lombardia passa al Regno di Sardegna, il Veneto resta austriaco e Cavour si dimette.\n\nSe avanzano dieci secondi, aggiungi che l’Italia centrale rifiutò il ritorno dei vecchi sovrani: è il ponte verso i plebisciti del 1860.'
      ]
    ],
    sources: [links.timeline, links.europe],
    pages: [links.chronology, links.review],
    materials: [links.dates]
  });
  createNote(project, {
    title: 'Confronto delle fonti',
    daysAgo: 5,
    body: body('confronto-delle-fonti'),
    chat: [
      [
        'Come concludo il confronto senza dire chi ha ragione?',
        'Chiudi dicendo **che cosa permette di sapere** ciascuna fonte:\n\n| | È utile per | Non basta per |\n| --- | --- | --- |\n| Tocqueville | paure e giudizi di un deputato liberale | motivi degli insorti |\n| Marx | l’interpretazione di un rivoluzionario | un resoconto diretto dei fatti |\n\nPoi indica la verifica che faresti: i registri degli arrestati, che riportano dati come il mestiere. Così il disaccordo è spiegato, non cancellato, e la conclusione apre una ricerca invece di assegnare un voto.'
      ]
    ],
    sources: [links.europe, links.timeline],
    pages: [links.workbook],
    materials: [links.cards]
  });
}
