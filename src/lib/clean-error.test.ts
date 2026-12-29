import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cleanError } from './clean-error.ts';

test('personal details never leave the phone in an error report', () => {
  const error = new Error('chest 95.5 for ann@example.com at https://x.supabase.co/a?token=abc id 3f2a1b9c-1111-4222-8333-444455556666');
  const { summary, stack } = cleanError(error);
  assert.equal(summary, 'Error: chest # for [email] at [link] id [id]');
  assert.ok(stack);
  assert.doesNotMatch(stack, /ann@|95\.5|token/);
});

test('things that are not errors are handled', () => {
  assert.deepEqual(cleanError('weight 70kg'), { summary: 'Error: weight #kg', stack: null });
  assert.equal(cleanError(undefined).summary, 'Error: undefined');
});
