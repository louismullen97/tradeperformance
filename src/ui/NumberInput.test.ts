import { expect, it } from 'vitest';
import { parse } from './NumberInput';

it('reads half-typed numbers as nothing yet, and losses as negative', () => {
  expect([parse(''), parse('-'), parse('.'), parse('-0.'), parse('-0.1'), parse('2.5')]).toEqual([null, null, null, -0, -0.1, 2.5]);
});
