import { describe, expect, it } from 'vitest';
import { compileScene } from '../scene-compiler';
import { renderForNanoBanana } from './nano-banana';

const c = (id: string, name: string) => ({
  id,
  name,
  description: `${name} description`,
  imageUrl: `data:image/png;base64,${id}`,
  visualDescriptor: null,
});

const l = (id: string, name: string) => ({
  id,
  name,
  description: `${name} description`,
  imageUrl: `data:image/png;base64,${id}`,
});

describe('renderForNanoBanana', () => {
  it('anchors a character reference inline with the correct Image N marker', () => {
    const compiled = compileScene({
      action: '@Chloé entre dans la pièce.',
      dialogue: '',
      characters: [c('c1', 'Chloé')],
      locations: [],
      style: null,
    });
    const { prompt, references } = renderForNanoBanana(compiled);
    expect(references).toHaveLength(1);
    expect(references[0].kind).toBe('character');
    expect(prompt).toContain('Image 1 = Person "@Chloé"');
    expect(prompt).toContain('Image 1 (@Chloé) entre dans la pièce.');
  });

  it('ALSO anchors a location reference inline — the 92ca1e9 regression fix', () => {
    const compiled = compileScene({
      action: '@Chloé entre dans le @van et démarre.',
      dialogue: '',
      characters: [c('c1', 'Chloé')],
      locations: [l('l1', 'van')],
      style: null,
    });
    const { prompt, references } = renderForNanoBanana(compiled);
    expect(references.map((r) => r.kind)).toEqual(['character', 'location']);
    // Both refs must appear in the legend in order…
    expect(prompt).toContain('Image 1 = Person "@Chloé"');
    expect(prompt).toContain('Image 2 = Location "@van"');
    // …and ALSO both refs must be anchored inline in the prose.
    expect(prompt).toContain('Image 1 (@Chloé) entre dans le Image 2 (@van)');
    // Crucially: no leftover {{ref:…}} token and no orphan @van.
    expect(prompt).not.toMatch(/\{\{ref:/);
    expect(prompt).not.toContain(' @van');
  });

  it('places the continuity anchor as Image 1 and shifts catalog refs by +1', () => {
    const compiled = compileScene({
      action: '@Chloé sort du @van.',
      dialogue: '',
      characters: [c('c1', 'Chloé')],
      locations: [l('l1', 'van')],
      style: null,
    });
    const { prompt, references } = renderForNanoBanana(compiled, {
      continuity: { imageUrl: 'data:image/png;base64,start' },
    });
    expect(references[0].kind).toBe('continuity');
    expect(references[1].label).toBe('Chloé');
    expect(references[2].label).toBe('van');
    // Catalog refs must be shifted: Chloé is now Image 2, van Image 3.
    expect(prompt).toContain('Image 1 = Continuity anchor');
    expect(prompt).toContain('Image 2 = Person "@Chloé"');
    expect(prompt).toContain('Image 3 = Location "@van"');
    expect(prompt).toContain('Image 2 (@Chloé) sort du Image 3 (@van).');
    expect(prompt).toContain('### CONTINUITY CONSTRAINT');
  });

  it('skips references whose imageUrl is null but keeps a textual @Label', () => {
    const compiled = compileScene({
      action: '@Chloé entre.',
      dialogue: '',
      characters: [{ ...c('c1', 'Chloé'), imageUrl: null }],
      locations: [],
      style: null,
    });
    const { prompt, references } = renderForNanoBanana(compiled);
    expect(references).toHaveLength(0);
    expect(prompt).toContain('@Chloé entre.');
  });

  it('omits dialogue from the prompt (silent keyframe contract)', () => {
    const compiled = compileScene({
      action: '@Chloé regarde Paul.',
      dialogue: 'Chloé — Salut, Paul.',
      characters: [c('c1', 'Chloé')],
      locations: [],
      style: null,
    });
    const { prompt } = renderForNanoBanana(compiled);
    expect(prompt).not.toContain('Salut, Paul');
  });

  it('includes the aspect ratio in the system instruction', () => {
    const compiled = compileScene({
      action: '@Chloé entre.',
      dialogue: '',
      characters: [c('c1', 'Chloé')],
      locations: [],
      style: null,
    });
    const { prompt } = renderForNanoBanana(compiled, { aspectRatio: '16:9' });
    expect(prompt).toContain('Format: 16:9 portrait orientation.');
  });

  it('inlines the user hint with HIGHEST PRIORITY framing when provided', () => {
    const compiled = compileScene({
      action: '@Chloé entre.',
      dialogue: '',
      characters: [c('c1', 'Chloé')],
      locations: [],
      style: null,
    });
    const { prompt } = renderForNanoBanana(compiled, {
      hint: 'golden hour, low angle',
    });
    expect(prompt).toContain('### USER HINTS (HIGHEST PRIORITY)');
    expect(prompt).toContain('golden hour, low angle');
  });
});
