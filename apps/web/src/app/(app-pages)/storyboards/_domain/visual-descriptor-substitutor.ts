/**
 * Substitutes @mentions in a text prompt with their physical descriptors
 * if available, to help AI models like Grok identify characters.
 *
 * Example: "@Ibrahim is walking" -> "the bearded man Ibrahim is walking"
 */

export function substituteVisualDescriptors(
  text: string,
  cast: Array<{ name: string; visualDescriptor: string | null }>,
  options: { keepName?: boolean } = {},
): string {
  if (!text || !cast.length) return text;

  let out = text;
  // Sort by name length descending to avoid partial matches (e.g. @Ibra vs @Ibrahim)
  const sortedCast = [...cast].sort((a, b) => b.name.length - a.name.length);

  for (const person of sortedCast) {
    if (!person.visualDescriptor) continue;

    // Matches @Name, @Name's, @Name, (with any unicode letters/numbers)
    const escapedName = person.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?:@)?\\b${escapedName}\\b`, 'gu');

    // Create a short version of the descriptor for repetitions (e.g. "the man", "the woman")
    const fullDesc = person.visualDescriptor.toLowerCase();
    let shortIdentifier = 'the character';
    if (fullDesc.includes('man')) shortIdentifier = 'the man';
    else if (fullDesc.includes('woman')) shortIdentifier = 'the woman';
    else if (fullDesc.includes('girl')) shortIdentifier = 'the girl';
    else if (fullDesc.includes('boy')) shortIdentifier = 'the boy';
    else if (fullDesc.includes('child')) shortIdentifier = 'the child';

    let count = 0;
    out = out.replace(regex, (match) => {
      count++;
      // Use full descriptor for the first mention, then the short identifier for repetitions
      const substitution = count === 1 ? `the ${person.visualDescriptor}` : shortIdentifier;
      
      // If keepName is true, we keep the @Nom alongside the description (e.g. for Kling)
      if (options.keepName) {
        return `${substitution} (${match})`;
      }
      return substitution;
    });
  }

  return out;
}
