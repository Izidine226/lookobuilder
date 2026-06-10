/**
 * Replace `@label` tokens in user text with numbered image slots so the
 * model correlates prose with the multimodal images that follow.
 *
 * `firstRefSlot` defaults to 2 because edit providers attach the source
 * canvas as Image 1 and numbered refs start at Image 2.
 */
export function bindReferenceMarkers(
  text: string,
  references: Array<{ label: string }>,
  firstRefSlot = 2,
): string {
  if (!text.trim() || references.length === 0) return text;

  let out = text;
  const indexed = references.map((ref, i) => ({
    label: ref.label,
    slot: i + firstRefSlot,
  }));
  const sorted = [...indexed].sort((a, b) => b.label.length - a.label.length);

  for (const { label, slot } of sorted) {
    const marker = `Image ${slot} (@${label})`;
    const name = escapeRegex(label);
    out = out.replace(new RegExp(`@${name}\\b`, 'gi'), marker);
  }
  return out;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
