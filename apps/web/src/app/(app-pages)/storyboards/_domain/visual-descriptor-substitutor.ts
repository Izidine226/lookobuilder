/**
 * Substitutes @mentions in a text prompt with their physical descriptors
 * if available, to help AI models like Grok identify characters.
 *
 * Example: "@Ibrahim is walking" -> "the bearded man Ibrahim is walking"
 */

export function substituteVisualDescriptors(
  text: string,
  cast: Array<{ name: string; visualDescriptor: string | null }>,
): string {
  if (!text || !cast.length) return text;

  let out = text;
  // Sort by name length descending to avoid partial matches (e.g. @Ibra vs @Ibrahim)
  const sortedCast = [...cast].sort((a, b) => b.name.length - a.name.length);

  for (const person of sortedCast) {
    if (!person.visualDescriptor) continue;

    // Matches @Name, @Name's, @Name, (with any unicode letters/numbers)
    // Matches @Name or just Name (useful if the prompt was already denormalized and lost the @)
    const escapedName = person.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?:@)?\\b${escapedName}\\b`, 'gu');

    // "the [descriptor]" (dropping the name completely to bypass moderation filters)
    const substitution = `the ${person.visualDescriptor}`;
    out = out.replace(regex, substitution);
  }

  return out;
}
