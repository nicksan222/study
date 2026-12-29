import { code, table } from '#tooling/seed/builders/content';
import { bullets, prose, section, steps, subsection } from '#tooling/seed/builders/rich-text';
import { createPage } from '#tooling/seed/harnesses/index';
import type { ProjectHarness } from '#tooling/seed/harnesses/index';

export function createHistoryPages(project: ProjectHarness) {
  const review = createPage(project, {
    title: 'Ottocento — mappa per il ripasso',
    description:
      'Distinguere trasformazioni economiche, conflitti sociali e progetti politici. Collegare industrializzazione, urbanizzazione e richieste di rappresentanza senza ridurle a una sola causa.',
    blocks: [
      prose(
        'Distinguere trasformazioni economiche, conflitti sociali e progetti politici. Collegare industrializzazione, urbanizzazione e richieste di rappresentanza senza ridurle a una sola causa.'
      ),
      section('1. Industria ed energia'),
      prose(
        'La prima industrializzazione comincia in **Gran Bretagna** dalla seconda metà del Settecento, con il cotone fra i settori trainanti. I ritmi cambiano molto da una regione all’altra.'
      ),
      prose(
        'Quale ruolo ebbe il **carbone**? Fornì energia alle macchine a vapore e alla siderurgia, favorendo la concentrazione industriale.'
      ),
      steps(
        'Le miniere più profonde hanno bisogno di pompe: nasce qui l’impiego della macchina a vapore.',
        [
          'I miglioramenti di Watt riducono il consumo di carbone.',
          'Con il moto rotatorio il vapore aziona anche le macchine tessili.'
        ],
        'La fabbrica dipende meno dai corsi d’acqua e può stabilirsi in città.',
        'Ferro e ferrovie abbassano i costi di trasporto e richiedono altro carbone.'
      ),
      section('2. Città e lavoro'),
      prose(
        'Che cosa si intende per **urbanizzazione**? L’aumento della popolazione che vive nelle città e la trasformazione delle loro funzioni economiche e sociali.'
      ),
      table([
        ['Cambiamento', 'Conseguenza', 'Risposta'],
        ['Orari imposti e sorveglianza', 'Conflitti su salari e ritmi', 'Associazioni operaie'],
        ['Lavoro dei bambini', 'Inchieste e campagne di riforma', 'Factory Act del 1833'],
        ['Città sovraffollate', 'Epidemie, alta mortalità', 'Public Health Act del 1848'],
        ['Città nuove senza deputati', 'Richieste di rappresentanza', 'Riforma elettorale del 1832']
      ]),
      prose('Gli esempi della tabella sono britannici: altrove tempi e strumenti furono diversi.'),
      section('3. L’ordine del 1815'),
      prose(
        'Quale ordine cercò di costruire il **Congresso di Vienna**? Un equilibrio tra potenze fondato sulla restaurazione dinastica e sul contenimento di nuove egemonie.'
      ),
      bullets(
        ['Tornarono molte dinastie.', 'Le repubbliche di Genova e Venezia, invece, no.'],
        ['Molte riforme sopravvissero.', 'In Francia restarono il Codice civile e i prefetti.'],
        'Le popolazioni non furono consultate sui nuovi confini.'
      ),
      section('4. Rivoluzioni'),
      table([
        ['Anno', 'Luoghi principali', 'Che cosa cambia subito', 'Che cosa resta'],
        ['1820–21', 'Spagna, Napoli, Piemonte', 'Costituzioni', 'Reti di esuli'],
        [
          '1830–31',
          'Francia, Belgio, Polonia',
          'Nuova dinastia a Parigi',
          'Il Belgio indipendente'
        ],
        [
          '1848–49',
          'Gran parte del continente',
          'Governi e assemblee',
          'Statuto albertino, fine dei vincoli feudali in Austria'
        ]
      ]),
      prose(
        'Perché il 1848 è chiamato *primavera dei popoli*? Per la diffusione contemporanea di rivolte costituzionali, democratiche e nazionali in molte regioni europee.'
      ),
      subsection('Perché le alleanze si spezzano'),
      prose(
        'Un nemico comune basta per abbattere un governo, non per decidere **chi vota**, **quali diritti ha chi lavora** e **dove passa il confine**.'
      ),
      section('5. L’unificazione italiana'),
      prose(
        'Il percorso fino al **1861** unisce diplomazia, guerra e mobilitazione. Il peso dei tre elementi cambia a ogni fase: nel 1859 contano soprattutto l’alleanza francese e gli eserciti, nel Mezzogiorno del 1860 la spedizione dei volontari.'
      ),
      section('Controllo prima di consegnare'),
      bullets(
        'Ho indicato almeno un attore, un luogo e una data per ogni affermazione?',
        'Ho distinto una causa di lungo periodo da un fattore scatenante?',
        'Ho evitato parole come *inevitabile* e *tutti*?',
        'Ho spiegato gli effetti anche quando la rivoluzione fu sconfitta?'
      )
    ]
  });
  const workbook = createPage(project, {
    title: 'Storia contemporanea — laboratorio',
    description: 'Quattro esercizi guidati su concetti, cause, fonti e scrittura del tema.',
    blocks: [
      prose(
        'Ogni esercizio richiede circa quindici minuti. Conviene scrivere una risposta propria prima di leggere la traccia di soluzione.'
      ),
      section('Esercizio 1 — Tre movimenti, tre domande'),
      prose('Confrontare gli obiettivi dei diversi movimenti senza considerarli sinonimi.'),
      table([
        ['Movimento', 'Obiettivo centrale', 'Domanda a cui risponde'],
        ['Liberale', 'Limiti costituzionali al potere', 'Come si limita chi governa?'],
        ['Democratico', 'Partecipazione politica più ampia', 'Chi deve decidere?'],
        ['Nazionale', 'Autonomia o unificazione', 'Quale comunità forma lo Stato?']
      ]),
      prose('Collegare ogni affermazione a un attore, un luogo e un momento specifici.'),
      subsection('Traccia di soluzione'),
      bullets(
        '**Liberale**: i sostenitori della monarchia di Luigi Filippo, Parigi, dopo il luglio 1830.',
        '**Democratico**: i cartisti britannici, dal 1838, con la richiesta del suffragio maschile.',
        '**Nazionale**: gli insorti polacchi del novembre 1830, contro il dominio russo.',
        '**Due insieme**: Mazzini, che voleva un’Italia unita *e* repubblicana.'
      ),
      section('Esercizio 2 — Ordinare le cause'),
      prose(
        'Parigi, febbraio 1848. Assegnare a ogni elemento un ruolo: condizione di lungo periodo, crisi recente o fattore scatenante.'
      ),
      table([
        ['Elemento', 'Ruolo', 'Motivo'],
        [
          'Suffragio molto ristretto',
          'Lungo periodo',
          'Presente per tutto il regno di Luigi Filippo'
        ],
        [
          'Cattivi raccolti e crisi del 1846–47',
          'Crisi recente',
          'Aggrava prezzi e disoccupazione'
        ],
        [
          'Divieto del banchetto riformista',
          'Fattore scatenante',
          'Porta la protesta nelle strade'
        ],
        [
          'Spari sulla folla del 23 febbraio',
          'Fattore scatenante',
          'Trasforma la protesta in insurrezione'
        ]
      ]),
      prose(
        'La distinzione serve a evitare due errori opposti: spiegare tutto con il pane o spiegare tutto con un banchetto vietato.'
      ),
      section('Esercizio 3 — Interrogare una fonte'),
      prose(
        'Carlo Cattaneo guidò il consiglio di guerra durante le Cinque giornate di Milano. Nello stesso 1848, in esilio, pubblicò a Parigi un racconto dell’insurrezione, molto critico verso Carlo Alberto e i moderati.'
      ),
      steps(
        [
          '**Posizione dell’autore.** Partecipa ai fatti ed è repubblicano e federalista.',
          'Conosce le decisioni interne al consiglio.',
          'Ha motivo di difendere le proprie scelte.'
        ],
        '**Momento.** Scrive dopo la sconfitta, quando si cercano responsabilità.',
        '**Destinatari.** Pubblica prima in francese: parla anche all’opinione pubblica europea.',
        '**Verifica.** Confronta con bandi, corrispondenza militare austriaca e testimonianze di parte moderata.'
      ),
      prose(
        'La fonte resta utile proprio perché è schierata: documenta gli scontri fra i vincitori di marzo oltre ai combattimenti.'
      ),
      section('Esercizio 4 — Dalla traccia alla scaletta'),
      prose(
        'Traccia: *Industrializzazione e conflitto politico in Europa nella prima metà dell’Ottocento.* Ecco una scaletta per due ore di scritto.'
      ),
      code(
        'Tesi       l’industria cambia gli attori del conflitto, non ne decide l’esito\n§ 1        fabbrica e città in Gran Bretagna: nuovi interessi, nuove richieste\n§ 2        1832 e cartismo: riforma per alcuni, esclusione per altri\n§ 3        Parigi, giugno 1848: la questione del lavoro divide i vincitori\n§ 4        obiezione: rivolte anche in regioni poco industriali (Palermo, Ungheria)\nConclusione  cause economiche e politiche si combinano in modo diverso',
        'text'
      ),
      subsection('Come usare il tempo'),
      table([
        ['Fase', 'Minuti'],
        ['Leggere le tracce e scegliere', '10'],
        ['Scaletta con date ed esempi', '20'],
        ['Stesura', '75'],
        ['Rilettura', '15']
      ]),
      prose(
        'Il paragrafo 4 è quello che distingue un buon tema: affronta un caso che sembra contraddire la tesi e la obbliga a diventare più precisa.'
      )
    ]
  });
  const chronology = createPage(project, {
    title: 'Cronologia ragionata, 1764–1861',
    description:
      'Le cinque date del corso, gli eventi da inserire fra l’una e l’altra e il legame che le unisce.',
    blocks: [
      prose(
        'Le righe in grassetto sono i cinque eventi di `timeline.json`. Gli altri servono a capire come si passa dall’uno all’altro.'
      ),
      section('Dalla filatura a Vienna'),
      table([
        ['Data', 'Evento', 'Perché conta'],
        ['**1764**', '**Spinning Jenny**', 'Una persona fila più fili insieme'],
        ['1769', 'Brevetti di Arkwright e di Watt', 'Filatura ad acqua, vapore più efficiente'],
        ['1789', 'Rivoluzione francese', 'La sovranità è attribuita alla nazione'],
        ['1804', 'Codice civile in Francia', 'Uguaglianza giuridica, tutela della proprietà'],
        ['**1815**', '**Conclusione del Congresso di Vienna**', 'Nuovo equilibrio europeo']
      ]),
      section('Dall’ordine alla rottura'),
      table([
        ['Data', 'Evento', 'Perché conta'],
        [
          '1820–21',
          'Rivoluzioni in Spagna, a Napoli e in Piemonte',
          'Prima prova per l’ordine di Vienna'
        ],
        [
          '**1830**',
          '**Rivoluzioni e richieste costituzionali**',
          'Cambio di dinastia in Francia, Belgio indipendente'
        ],
        ['1832', 'Riforma elettorale britannica', 'Più rappresentanza alle città industriali'],
        ['1838', 'Carta del popolo', 'Richiesta del suffragio maschile'],
        ['**1848**', '**Rivoluzioni in molte regioni europee**', 'Alleanze ampie, poi divise']
      ]),
      section('Dalla sconfitta al Regno d’Italia'),
      table([
        ['Data', 'Evento', 'Perché conta'],
        ['1849', 'Sconfitta sarda a Novara', 'Lo Statuto albertino resta in vigore'],
        ['1858', 'Accordi di Plombières', 'Alleanza con Napoleone III'],
        ['1859', 'Seconda guerra d’indipendenza', 'Lombardia al Regno di Sardegna'],
        ['1860', 'Plebisciti e spedizione dei Mille', 'Centro e Mezzogiorno'],
        ['**1861**', '**Proclamazione del Regno d’Italia**', 'Stato unitario senza Veneto e Roma']
      ]),
      section('Tre fili da seguire'),
      bullets(
        [
          '**Rappresentanza**: 1789, 1830, 1832, 1838, 1848.',
          'A ogni data chiedersi chi vota e chi rimane escluso.'
        ],
        ['**Lavoro**: 1764, 1769, giugno 1848.', 'Dalla macchina al diritto al lavoro.'],
        ['**Nazione**: 1815, 1830, 1848, 1861.', 'Confini decisi dalle potenze o rivendicati.']
      ),
      prose(
        'Venire prima non significa causare. La Jenny precede Vienna di cinquantuno anni, ma nessun meccanismo diretto collega i due fatti.'
      )
    ]
  });

  return { review, workbook, chronology };
}
