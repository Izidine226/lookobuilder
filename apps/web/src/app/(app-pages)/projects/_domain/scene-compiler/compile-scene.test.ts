import { describe, expect, it } from 'vitest';
import { compileScene, REF_TOKEN } from './index';
import type { CompilerCharacter, CompilerLocation } from './types';

const char = (
  id: string,
  name: string,
  withPhoto = true,
): CompilerCharacter => ({
  id,
  name,
  description: `Decription of ${name}`,
  imageUrl: withPhoto ? `data:image/png;base64,${id}` : null,
  visualDescriptor: null,
});

const loc = (
  id: string,
  name: string,
  withPhoto = true,
): CompilerLocation => ({
  id,
  name,
  description: `Description of ${name}`,
  imageUrl: withPhoto ? `data:image/png;base64,${id}` : null,
});

describe('compileScene', () => {
  it('resolves a single character mention with @ prefix', () => {
    const out = compileScene({
      action: '@Chloé entre dans la pièce.',
      dialogue: '',
      characters: [char('c1', 'Chloé')],
      locations: [],
      style: null,
    });
    expect(out.action).toBe(`${REF_TOKEN('c1')} entre dans la pièce.`);
    expect(out.references).toHaveLength(1);
    expect(out.references[0]).toMatchObject({
      refId: 'c1',
      kind: 'character',
      label: 'Chloé',
    });
    expect(out.warnings).toHaveLength(0);
  });

  it('resolves a character mention WITHOUT @ prefix (bare name)', () => {
    const out = compileScene({
      action: 'Chloé entre dans la pièce.',
      dialogue: '',
      characters: [char('c1', 'Chloé')],
      locations: [],
      style: null,
    });
    expect(out.action).toBe(`${REF_TOKEN('c1')} entre dans la pièce.`);
  });

  it('resolves a location alongside a character (the 92ca1e9 regression case)', () => {
    const out = compileScene({
      action: '@Chloé entre dans le @van et démarre.',
      dialogue: '',
      characters: [char('c1', 'Chloé')],
      locations: [loc('l1', 'van')],
      style: null,
    });
    expect(out.references).toHaveLength(2);
    expect(out.references.map((r) => r.kind)).toEqual(['character', 'location']);
    expect(out.action).toContain(REF_TOKEN('c1'));
    expect(out.action).toContain(REF_TOKEN('l1'));
  });

  it('orders references by first appearance across action ∥ plan ∥ dialogue', () => {
    const out = compileScene({
      action: '@Zoé fume.',
      actionPlan: 'La caméra suit @Chloé.',
      dialogue: '@Sam — Salut.',
      characters: [
        char('z', 'Zoé'),
        char('c', 'Chloé'),
        char('s', 'Sam'),
      ],
      locations: [],
      style: null,
    });
    expect(out.references.map((r) => r.refId)).toEqual(['z', 'c', 's']);
  });

  it('uses Unicode word boundaries — "Sam" does NOT match inside "samedi"', () => {
    const out = compileScene({
      action: 'On est samedi soir.',
      dialogue: '',
      characters: [char('s', 'Sam')],
      locations: [],
      style: null,
    });
    expect(out.references).toHaveLength(0);
    expect(out.action).toBe('On est samedi soir.');
  });

  it('prefers the longest name when names overlap ("Anna Maria" vs "Anna")', () => {
    const out = compileScene({
      action: '@Anna Maria regarde @Anna.',
      dialogue: '',
      characters: [char('am', 'Anna Maria'), char('a', 'Anna')],
      locations: [],
      style: null,
    });
    expect(out.action).toBe(
      `${REF_TOKEN('am')} regarde ${REF_TOKEN('a')}.`,
    );
  });

  it('emits a warning for an @mention that matches no catalog entry', () => {
    const out = compileScene({
      action: '@Marie entre dans le @Café du coin.',
      dialogue: '',
      characters: [char('c1', 'Chloé')],
      locations: [loc('l1', 'van')],
      style: null,
    });
    expect(out.references).toHaveLength(0);
    expect(out.warnings.some((w) => w.includes('@Marie'))).toBe(true);
  });

  it('emits a warning when a resolved reference has no photo', () => {
    const out = compileScene({
      action: '@Chloé entre.',
      dialogue: '',
      characters: [char('c1', 'Chloé', false)],
      locations: [],
      style: null,
    });
    expect(out.references).toHaveLength(1);
    expect(out.warnings.some((w) => w.includes('Chloé'))).toBe(true);
  });
});
