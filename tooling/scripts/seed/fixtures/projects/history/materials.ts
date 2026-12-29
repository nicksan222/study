import {
  choice,
  fillBlank,
  matching,
  multipleChoice,
  openQuestion,
  ordering,
  trueFalse
} from '#tooling/seed/builders/quiz';
import { createFlashcards, createQuiz } from '#tooling/seed/harnesses/index';
import type { ProjectHarness } from '#tooling/seed/harnesses/index';

export function createHistoryMaterials(project: ProjectHarness) {
  const cards = createFlashcards(
    project,
    'Storia contemporanea — concetti chiave',
    [
      [
        'Che cosa si intende per urbanizzazione?',
        'L’aumento della popolazione che vive nelle città e la trasformazione delle loro funzioni economiche e sociali.'
      ],
      [
        'Quale ruolo ebbe il carbone?',
        'Fornì energia alle macchine a vapore e alla siderurgia, favorendo la concentrazione industriale.'
      ],
      [
        'Quale ordine cercò di costruire il Congresso di Vienna?',
        'Un equilibrio tra potenze fondato sulla restaurazione dinastica e sul contenimento di nuove egemonie.'
      ],
      [
        'Perché il 1848 è chiamato primavera dei popoli?',
        'Per la diffusione contemporanea di rivolte costituzionali, democratiche e nazionali in molte regioni europee.'
      ],
      [
        'Santa Alleanza e Quadruplice Alleanza: chi ne fa parte?',
        'Alla Santa Alleanza aderiscono inizialmente Russia, Austria e Prussia. Nella Quadruplice c’è anche la Gran Bretagna.'
      ],
      [
        'La spinning jenny richiedeva una fabbrica?',
        'No. Era azionata a mano e poteva stare in casa. Il filatoio di Arkwright, invece, usava una forza motrice esterna.'
      ],
      [
        'Quale miglioramento introdusse Watt?',
        'Il condensatore separato, brevettato nel 1769, che ridusse il consumo di carbone rispetto alla macchina di Newcomen.'
      ],
      [
        'Che cosa stabilì il Factory Act del 1833?',
        'Vietò il lavoro sotto i 9 anni in gran parte delle fabbriche tessili, limitò gli orari dei più giovani e istituì ispettori.'
      ],
      [
        'In che cosa differiscono liberali e democratici?',
        'I liberali vogliono limitare il potere con garanzie costituzionali; i democratici vogliono estendere la partecipazione politica.'
      ],
      [
        'Perché il titolo «re dei francesi» è significativo?',
        'Lega Luigi Filippo alla nazione e non al possesso dinastico del territorio, come faceva «re di Francia».'
      ],
      [
        'Perché l’indipendenza belga riuscì e quella polacca no?',
        'Le potenze accettarono la separazione del Belgio alla conferenza di Londra; la Polonia affrontò da sola la repressione russa.'
      ],
      [
        'Perché le giornate di giugno 1848 sono una svolta?',
        'La repubblica reprime un’insurrezione operaia: l’alleanza di febbraio tra borghesia e lavoratori si rompe.'
      ],
      [
        'Che cosa rimase del 1848 nel Regno di Sardegna?',
        'Lo Statuto albertino, poi esteso al Regno d’Italia.'
      ],
      [
        'Quali territori mancavano al Regno d’Italia nel 1861?',
        'Soprattutto il Veneto, annesso nel 1866, e Roma, presa nel 1870.'
      ]
    ],
    [
      {
        daysAgo: 12,
        ratings: ['good', 'good', 'hard', 'good', 'again', 'again', 'hard', 'good']
      },
      {
        daysAgo: 9,
        ratings: [
          'easy',
          'good',
          'good',
          'good',
          'hard',
          'good',
          'good',
          'good',
          'hard',
          'again',
          'again'
        ]
      },
      {
        daysAgo: 5,
        ratings: [
          'good',
          'good',
          'good',
          'easy',
          'again',
          'good',
          'good',
          'hard',
          'good',
          'good',
          'hard',
          'good',
          'hard',
          'good'
        ]
      },
      {
        daysAgo: 2,
        ratings: ['easy', 'good', 'good', 'good', 'good', 'good', 'hard', 'good', 'good', 'good']
      }
    ]
  );
  const quiz = createQuiz(
    project,
    'Storia contemporanea — esercitazione',
    [
      choice(
        'Quale settore guidò la prima industrializzazione britannica?',
        'Il tessile cotoniero',
        ['L’elettronica', 'La chimica dei coloranti', 'L’industria automobilistica'],
        'Il cotone fu centrale nella prima meccanizzazione, prima dell’elettrificazione.'
      ),
      choice(
        'Quale congresso ridisegnò l’Europa dopo Napoleone?',
        'Il Congresso di Vienna',
        [
          'Il Congresso di Berlino del 1878',
          'Il Congresso di Parigi del 1856',
          'Il Congresso di Verona del 1822'
        ],
        'Il Congresso di Vienna si svolse nel 1814–1815 e ridefinì l’equilibrio europeo.'
      ),
      ordering(
        'Mettere in ordine cronologico questi eventi.',
        [
          'Atto finale del Congresso di Vienna',
          'Trois Glorieuses a Parigi',
          'Cinque giornate di Milano',
          'Accordi di Plombières',
          'Proclamazione del Regno d’Italia'
        ],
        'Le date sono 1815, 1830, 1848, 1858 e 1861.'
      ),
      matching(
        'Abbinare ogni protagonista al suo progetto per l’Italia.',
        [
          ['Giuseppe Mazzini', 'Repubblica unitaria'],
          ['Carlo Cattaneo', 'Repubblica federale'],
          ['Vincenzo Gioberti, prima del 1848', 'Confederazione presieduta dal papa']
        ],
        'Tutti e tre pensano alla nazione, ma con forme di Stato diverse.'
      ),
      multipleChoice(
        'Quali richieste comparivano nella Carta del popolo del 1838?',
        ['Suffragio universale maschile', 'Voto segreto'],
        ['Voto alle donne', 'Abolizione della monarchia'],
        'La Carta chiedeva sei riforme del voto e del Parlamento. Non prevedeva il suffragio femminile né la repubblica.'
      ),
      trueFalse(
        'La prima insurrezione del 1848 scoppiò a Parigi.',
        false,
        'Palermo insorse il 12 gennaio, più di un mese prima delle giornate parigine di febbraio.'
      ),
      fillBlank(
        'Con l’armistizio di ____, nel luglio 1859, Napoleone III fermò la guerra contro l’Austria.',
        'Villafranca',
        'L’armistizio dell’11 luglio lasciò il Veneto all’Austria e portò alle dimissioni di Cavour.'
      ),
      openQuestion(
        'Distinguere liberalismo, democrazia e nazionalismo.',
        'Limiti costituzionali, ampiezza della partecipazione e autonomia nazionale sono questioni differenti che possono intrecciarsi.',
        'Collegare le definizioni ad attori e contesti concreti.'
      )
    ],
    [
      {
        daysAgo: 9,
        minutes: 15,
        answers: [
          'correct',
          'correct',
          'correct',
          'correct',
          { chose: ['Suffragio universale maschile', 'Voto alle donne'] },
          { chose: ['true'] },
          'correct',
          {
            wrote:
              'I liberali vogliono la costituzione, i democratici il voto per tutti e i nazionalisti l’indipendenza.',
            score: 0.5,
            feedback:
              'Le tre definizioni sono corrette ma isolate. Servono almeno un esempio datato e un caso in cui due posizioni si sovrappongono; per «tutti» bisogna precisare che di solito si intendevano gli uomini.'
          }
        ]
      },
      {
        daysAgo: 3,
        minutes: 12,
        answers: [
          'correct',
          'correct',
          'correct',
          'correct',
          { chose: ['Suffragio universale maschile'] },
          'correct',
          'correct',
          {
            wrote:
              'Il liberalismo limita il potere con una costituzione, come nella Francia di Luigi Filippo, dove però votavano in pochi. La democrazia allarga la partecipazione: i cartisti chiedevano il suffragio maschile. Il nazionalismo riguarda la comunità che forma lo Stato. Mazzini unisce il secondo e il terzo, perché vuole un’Italia unita e repubblicana.',
            score: 0.9,
            feedback:
              'Ottima distinzione, con esempi pertinenti e un caso di sovrapposizione. Per completarla, aggiungere le date e un movimento nazionale non democratico.'
          }
        ]
      }
    ]
  );
  const dates = createFlashcards(
    project,
    'Date e trattati — ripasso rapido',
    [
      ['Che cosa accadde il 9 giugno 1815?', 'Fu firmato l’Atto finale del Congresso di Vienna.'],
      [
        'Quando avvennero le Trois Glorieuses?',
        'Il 27, 28 e 29 luglio 1830, dopo le ordinanze di Carlo X.'
      ],
      [
        'Quando fu concesso lo Statuto albertino?',
        'Il 4 marzo 1848, da Carlo Alberto, nel Regno di Sardegna.'
      ],
      ['Quando si combatterono le Cinque giornate di Milano?', 'Dal 18 al 22 marzo 1848.'],
      [
        'Che cosa concordarono Cavour e Napoleone III a Plombières?',
        'Nel luglio 1858, l’appoggio francese in caso di guerra provocata dall’Austria, in cambio di compensi territoriali.'
      ],
      ['In che giorno fu proclamato il Regno d’Italia?', 'Il 17 marzo 1861.']
    ],
    [{ daysAgo: 4, ratings: ['hard', 'good', 'good', 'easy', 'again', 'good'] }]
  );

  return { cards, quiz, dates };
}
