import type { MaterialSummaryDto, Note, Project, SearchResult } from '@study/contracts';

export type Subjects = readonly Project[];

export type Notes = readonly Note[];

export type Materials = readonly MaterialSummaryDto[];

export type SearchResults = SearchResult;
