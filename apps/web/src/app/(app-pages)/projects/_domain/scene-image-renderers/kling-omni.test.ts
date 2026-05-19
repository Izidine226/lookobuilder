import { describe, expect, it } from 'vitest';
import { compileScene } from '../scene-compiler';
import { renderForKlingOmni } from './kling-omni';

const c = (id: string, name: string) => ({
  id,
  name,
  description: `${name} description`,
  imageUrl: `data:image/png;base64,${id}`,
  visualDescriptor: null,
});

describe('renderForKlingOmni', () => {
  it('produces element_N + image_N slots for characters in scene order', () => {
    const compiled = compileScene({
      action: '@Chloé entre. @Zoé suit.',
      dialogue: '',
      characters: [c('c1', 'Chloé'), c('c2', 'Zoé')],
      locations: [],
      style: null,
    });
    const { prompt, slots } = renderForKlingOmni(compiled);
    expect(slots.map((s) => `${s.kind}_${s.index}`)).toEqual([
      'element_1',
      'image_1',
      'element_2',
      'image_2',
    ]);
    expect(prompt).toContain('<<<element_1>>> = Chloé');
    expect(prompt).toContain('<<<element_2>>> = Zoé');
    expect(prompt).toContain('<<<element_1>>> entre. <<<element_2>>> suit.');
    expect(prompt).toContain('## References');
    expect(prompt).toContain('<<<image_1>>> = Chloé (réf. visuelle)');
  });

  it('does NOT bind locations to element slots (Kling parity)', () => {
    const compiled = compileScene({
      action: '@Chloé sort du @van.',
      dialogue: '',
      characters: [c('c1', 'Chloé')],
      locations: [
        { id: 'l1', name: 'van', description: 'noir', imageUrl: 'data:loc' },
      ],
      style: null,
    });
    const { prompt, slots } = renderForKlingOmni(compiled);
    expect(slots.find((s) => s.label === 'van')).toBeUndefined();
    // Location is collapsed back to "@van" prose — Kling doesn't slot it.
    expect(prompt).toContain('<<<element_1>>> sort du @van.');
  });

  it('expands shot tags inline', () => {
    const compiled = compileScene({
      action: '[GP] @Chloé regarde l\'objectif.',
      dialogue: '',
      characters: [c('c1', 'Chloé')],
      locations: [],
      style: null,
    });
    const { prompt } = renderForKlingOmni(compiled);
    expect(prompt).not.toContain('[GP]');
    expect(prompt).toMatch(/\(.+\) <<<element_1>>>/);
  });
});
