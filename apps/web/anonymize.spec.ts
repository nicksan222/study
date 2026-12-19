import { describe, expect, test } from 'vite-plus/test';

import { anonymize } from './anonymize.ts';

describe('anonymize', () => {
  test.each([
    ['https://study.example/app/', 'https://study.example/app/'],
    ['https://study.example/app/library?query=cells#top', 'https://study.example/app/library'],
    [
      'https://study.example/app/materials/0F8FAD5B-D9CB-469F-A165-70867728950E',
      'https://study.example/app/materials/[id]'
    ],
    [
      'https://study.example/app/practice/generations/7c9e6679-7425-40de-944b-e07fc1f90ae7/x',
      'https://study.example/app/practice/generations/[id]/x'
    ],
    ['https://study.example/app/notes/not-a-uuid', 'https://study.example/app/notes/not-a-uuid']
  ])('%s reports as %s', (href, expected) => {
    expect(anonymize(href)).toBe(expected);
  });
});
