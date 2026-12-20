/** One passage of a paper as printed: a paragraph split where the PDF turns the page is two blocks. */
export type PaperBlock = {
  kind: 'heading' | 'subheading' | 'paragraph';
  text: string;
  page: number;
  /** The paragraph started on the previous page. */
  continued?: true;
};

/** An open-access paper, as extracted once from its PubMed Central PDF and kept here. */
export type Paper = {
  id: string;
  pmcid: string;
  doi: string;
  title: string;
  authors: string[];
  journal: string;
  year: number;
  licence: { name: string; url: string };
  pages: number;
  blocks: PaperBlock[];
};
