// Who publishes Study and answers for the personal data its website handles. The legal pages
// print these, so a change here reaches the privacy policy and the terms in both languages.
// An empty field is left out of the page.

interface Operator {
  /** The person or company that acts as data controller. */
  name: string;
  /** A postal address, on one line. */
  address: string;
  /** Where privacy requests go. */
  email: string;
  /** A VAT number, when the operator is a business. */
  vat: string;
}

export const operator: Operator = {
  name: 'Nicholas Santi',
  address: '',
  email: '',
  vat: ''
};

/** The day the legal pages last changed, as an ISO date. */
export const legalUpdated = '2026-12-20';

/** Where the guide's source and its public issue tracker live. */
export const repo = 'https://github.com/nicksan222/study';
