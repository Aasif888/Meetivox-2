// A single word (including a short answer in any language) is meaningful.
// Strip only explicit non-speech annotations, never names or short sentences.
export function meaningfulTranscript(text: string | null | undefined) {
  return !!text && /[\p{L}\p{N}]/u.test(text.replace(/\[(?:silence|inaudible|unintelligible|noise|background noise|music|applause)\]|\((?:silence|inaudible|unintelligible|noise|background noise|music|applause)\)/gi, ''));
}
